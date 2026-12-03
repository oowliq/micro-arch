import { afterEach, expect, test } from "bun:test";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { CommandContext } from "@micro-chef/core";
import { createRegistry } from "@micro-chef/core";
import { createOpenApiPlugin } from "../src/index";
import { detectGenerators, generateOpenApi } from "../src/generate";
import { resolveOutputDirectory } from "../src/output";

const roots: string[] = [];
const servers: ReturnType<typeof Bun.serve>[] = [];
const packageRoot = resolve(import.meta.dir, "..");
const specification = {
  openapi: "3.0.3",
  info: { title: "Catalog", version: "1" },
  servers: [{ url: "https://internal.example.com/root", name: "internal" }],
  paths: {
    "/products/{id}": {
      servers: [{ url: "https://internal.example.com/path" }],
      get: {
        servers: [{ url: "https://internal.example.com/operation" }],
        operationId: "getProduct",
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: {
          "200": {
            description: "Product",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Product" },
              },
            },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Product: {
        type: "object",
        required: ["id"],
        properties: { id: { type: "string" } },
      },
    },
  },
};

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.stop(true);
  }

  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function fixture(manifest: object = {}) {
  const root = await mkdtemp(join(tmpdir(), "chef openapi "));
  roots.push(root);
  await writeFile(join(root, "package.json"), JSON.stringify(manifest));
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => Response.json(specification),
  });
  servers.push(server);
  const messages: string[] = [];
  const context: CommandContext = {
    root,
    command: "openapi",
    mode: "production",
    app: { scope: "test", name: "catalog" },
    config: { backends: [{ from: "/api", to: server.url.origin }] },
    signal: new AbortController().signal,
    logger: {
      info: (message) => messages.push(message),
      warn: (message) => messages.push(message),
      error: (message) => messages.push(message),
    },
    onDispose() {},
  };

  return { root, server, context, messages };
}

async function generatedText(directory: string) {
  const files = await readdir(directory, { recursive: true });
  const typescript = files.filter((file) => file.endsWith(".ts")).sort();

  return (
    await Promise.all(
      typescript.map((file) => readFile(join(directory, file), "utf8")),
    )
  ).join("\n");
}

test("detects only the consumer's direct dependency declarations", async () => {
  const { root } = await fixture();
  expect(await detectGenerators(root)).toEqual({
    faker: false,
    reactQuery: false,
    msw: false,
  });
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      dependencies: { "@tanstack/react-query": "^5" },
      devDependencies: { "@faker-js/faker": "^10" },
      optionalDependencies: { msw: "^3" },
    }),
  );
  expect(await detectGenerators(root)).toEqual({
    faker: true,
    reactQuery: true,
    msw: true,
  });
  await writeFile(
    join(root, "package.json"),
    '{"peerDependencies":{"msw":"^3"}}',
  );
  expect((await detectGenerators(root)).msw).toBe(true);
  await writeFile(join(root, "package.json"), '{"dependencies":{"msw":null}}');
  await expect(detectGenerators(root)).rejects.toThrow("package.json");
});

for (const mask of [0, 1, 2, 3, 4, 5, 6, 7]) {
  test(`generates and typechecks optional generators combination ${mask}`, async () => {
    const dependencies: Record<string, string> = {};
    if (mask & 1) {
      dependencies["@faker-js/faker"] = "^10";
    }
    if (mask & 2) {
      dependencies["@tanstack/react-query"] = "^5";
    }
    if (mask & 4) {
      dependencies.msw = "^3";
    }
    const { root, context, messages } = await fixture({ dependencies });
    await generateOpenApi(
      {
        schema: async (backend) =>
          `${backend.to}/openapi.json?token=private-value`,
        outputDir: "src/generated",
      },
      context,
    );
    const output = join(root, "src/generated/backend-api");
    const code = await generatedText(output);
    expect(code).toContain("getProduct");
    expect(code).toContain("/api");
    expect(code.includes("@faker-js/faker")).toBe(Boolean(mask & 1));
    expect(code.includes("@tanstack/react-query")).toBe(Boolean(mask & 2));
    expect(code.includes("msw/http")).toBe(Boolean(mask & 4));
    expect(code).not.toContain("private-value");
    expect(
      code.split("\n").filter((line) => line.includes("internal.example.com")),
    ).toEqual([]);
    expect(messages.join("\n")).not.toContain("private-value");
    await symlink(
      join(packageRoot, "node_modules"),
      join(root, "node_modules"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await writeFile(
      join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          skipLibCheck: true,
          target: "ES2022",
          module: "Preserve",
          moduleResolution: "Bundler",
          noEmit: true,
        },
        include: ["src/**/*.ts"],
      }),
    );
    const compiler = Bun.spawn(
      ["pnpm", "exec", "tsc", "--noEmit", "-p", join(root, "tsconfig.json")],
      { cwd: packageRoot, stdout: "pipe", stderr: "pipe" },
    );
    const [stdout, stderr, status] = await Promise.all([
      new Response(compiler.stdout).text(),
      new Response(compiler.stderr).text(),
      compiler.exited,
    ]);
    expect({ status, stdout, stderr }).toEqual({
      status: 0,
      stdout: "",
      stderr: "",
    });
  }, 30_000);
}

test("regeneration removes stale mocks and preserves the previous generation on invalid schemas", async () => {
  const { root, context, server } = await fixture({
    dependencies: { msw: "^3" },
  });
  const options = {
    schema: (backend: { to: string }) => `${backend.to}/openapi.json`,
    outputDir: "generated",
  };
  await generateOpenApi(options, context);
  expect(await generatedText(join(root, "generated/backend-api"))).toContain(
    "msw/http",
  );
  await writeFile(join(root, "package.json"), "{}");
  await generateOpenApi(options, context);
  const before = await generatedText(join(root, "generated/backend-api"));
  expect(before).not.toContain("msw/http");
  server.reload({
    fetch: () => new Response("broken secret-value", { status: 500 }),
  });
  await expect(generateOpenApi(options, context)).rejects.toThrow("не удалось");
  expect(await generatedText(join(root, "generated/backend-api"))).toBe(before);
  expect(
    (await readdir(join(root, "generated"))).some((file) =>
      file.startsWith(".chef-openapi-"),
    ),
  ).toBe(false);
});

test("hooks generate for dev and build only, using the final backend configuration", async () => {
  const { root, context } = await fixture();
  const seen: string[] = [];
  const plugin = createOpenApiPlugin({
    schema: (backend) => {
      seen.push(backend.to);
      return `${backend.to}/openapi.json`;
    },
    outputDir: () => "generated/catalog",
  });
  const registry = createRegistry();
  plugin.setup(registry.api(plugin.id));
  for (const command of ["preview", "help", "openapi"]) {
    for (const hook of registry.hooks.beforeCommand) {
      await hook({ ...context, command });
    }
  }
  expect(seen).toHaveLength(0);
  for (const command of ["dev", "build"]) {
    for (const hook of registry.hooks.beforeCommand) {
      await hook({ ...context, command });
    }
  }
  expect(seen).toHaveLength(2);
  expect(await generatedText(join(root, "generated/catalog"))).toContain(
    "getProduct",
  );
});

test("supports multiple backends and skipping a schema", async () => {
  const { root, context, server } = await fixture();
  await generateOpenApi(
    {
      schema: (backend) =>
        backend.attributes?.skip ? undefined : `${backend.to}/schema`,
      outputDir: "generated",
    },
    {
      ...context,
      config: {
        backends: [
          { from: "/one", to: server.url.origin },
          { from: "/two", to: server.url.origin },
          { from: "/skip", to: "ignored", attributes: { skip: "yes" } },
        ],
      },
    },
  );
  expect((await readdir(join(root, "generated"))).sort()).toEqual([
    "backend-one",
    "backend-two",
  ]);
  expect(await generatedText(join(root, "generated/backend-one"))).toContain(
    "/one",
  );
  expect(await generatedText(join(root, "generated/backend-two"))).toContain(
    "/two",
  );
});

test("rejects unsafe and colliding outputs before any generation", async () => {
  const { root, context, server } = await fixture();
  const schema = () => `${server.url.origin}/schema`;
  for (const directory of [
    ".",
    "../escape",
    "node_modules/client",
    ".git/client",
  ]) {
    await expect(
      generateOpenApi({ schema, outputDir: () => directory }, context),
    ).rejects.toThrow("outputDir");
  }
  await mkdir(join(root, "owned"));
  await writeFile(join(root, "owned/user.ts"), "keep");
  await expect(
    generateOpenApi({ schema, outputDir: () => "owned" }, context),
  ).rejects.toThrow("пользовательские файлы");
  expect(await readFile(join(root, "owned/user.ts"), "utf8")).toBe("keep");
  await symlink(
    tmpdir(),
    join(root, "linked"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await expect(
    generateOpenApi({ schema, outputDir: () => "linked/out" }, context),
  ).rejects.toThrow("ссылки");
  await expect(
    generateOpenApi(
      { schema, outputDir: "generated" },
      {
        ...context,
        config: {
          backends: [
            { from: "/api/users", to: "ignored" },
            { from: "/api-users", to: "ignored" },
          ],
        },
      },
    ),
  ).rejects.toThrow("пересекаются");
});

test("skipping all backends needs neither a manifest nor Kubb", async () => {
  const { root, context } = await fixture();
  await rm(join(root, "package.json"));
  await generateOpenApi(
    { schema: () => undefined, outputDir: "generated" },
    context,
  );
  expect(await readdir(root)).toEqual([]);
});

test("rejects output collisions that differ only by case before replacing any backend", async () => {
  const { root, context, server } = await fixture();
  await expect(
    generateOpenApi(
      { schema: () => `${server.url.origin}/schema`, outputDir: "generated" },
      {
        ...context,
        config: {
          backends: [
            { from: "/API", to: "ignored" },
            { from: "/api", to: "ignored" },
          ],
        },
      },
    ),
  ).rejects.toThrow("пересекаются");
  expect(await readdir(root)).toEqual(["package.json"]);
});

test("absolute output paths work when the project root is a symlink", async () => {
  const { root } = await fixture();
  const link = join(root, "project-link");
  await symlink(root, link, process.platform === "win32" ? "junction" : "dir");
  expect(await resolveOutputDirectory(link, join(link, "generated"))).toBe(
    join(root, "generated"),
  );
});

test("generated fetch client calls the public backend path and decodes its response", async () => {
  const { root, context, server } = await fixture();
  await generateOpenApi(
    { schema: (backend) => `${backend.to}/schema`, outputDir: "generated" },
    context,
  );
  const output = join(root, "generated/backend-api");
  const { client } = await import(join(output, ".kubb/client.ts"));
  const { getProduct } = await import(join(output, "clients/getProduct.ts"));
  const path = client.getUrl({
    url: "/products/{id}",
    path: { id: "red apple" },
  });
  expect(path).toBe("/api/products/red%20apple");
  let requested = "";
  server.reload({
    fetch(request) {
      requested = new URL(request.url).pathname;
      return Response.json({ id: "red apple" });
    },
  });
  const response = await getProduct({
    path: { id: "red apple" },
    baseURL: `${server.url.origin}${client.getConfig().baseURL}`,
  });
  expect(requested).toBe(path);
  expect(response.data).toEqual({ id: "red apple" });
});

test("cancels a pending schema request without publishing output", async () => {
  const { root, context, server } = await fixture();
  const controller = new AbortController();
  server.reload({ fetch: () => new Promise<Response>(() => {}) });
  const pending = generateOpenApi(
    { schema: () => `${server.url.origin}/schema`, outputDir: "generated" },
    { ...context, signal: controller.signal },
  );
  setTimeout(() => controller.abort(new Error("cancelled")), 100);
  await expect(pending).rejects.toThrow("cancelled");
  expect(await readdir(join(root, "generated"))).toEqual([]);
}, 5000);
