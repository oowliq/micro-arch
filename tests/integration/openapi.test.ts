import { expect, test } from "bun:test";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixture, start } from "./support";

const pluginEntry = pathToFileURL(
  resolve("packages/plugin-openapi/dist/index.js"),
).href;
const specification = {
  openapi: "3.0.3",
  info: { title: "Catalog", version: "1" },
  paths: {
    "/products": {
      get: {
        operationId: "getProducts",
        responses: {
          "200": {
            description: "OK",
            content: {
              "application/json": {
                schema: { type: "array", items: { type: "string" } },
              },
            },
          },
        },
      },
    },
  },
};

test("openapi command uses transformed backends and help stays lazy", async () => {
  let requests = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      requests += 1;
      expect(new URL(request.url).pathname).toBe("/service/schema.json");
      return Response.json(specification);
    },
  });
  const project = await fixture(`
import { createOpenApiPlugin } from ${JSON.stringify(pluginEntry)};
export default {
  app: { scope: 'test', name: 'openapi' },
  preset: {},
  backends: [{ from: '/catalog', to: 'not-resolved' }],
  configTransformers: [config => ({ ...config, backends: config.backends.map(backend => ({ ...backend, to: ${JSON.stringify(`${server.url.origin}/service`)}, attributes: { schema: 'schema.json' } })) })],
  plugins: [createOpenApiPlugin({
    schema: backend => backend.to + '/' + backend.attributes.schema,
    outputDir: 'src/generated'
  })]
};`);

  try {
    await writeFile(join(project.root, "package.json"), "{}");
    for (const command of [
      ["openapi", "--help"],
      ["help", "--project"],
    ]) {
      const help = await start(project.root, command).result();
      expect(help.code).toBe(0);
      expect(help.out).toContain("openapi");
    }
    const skipped = await start(project.root, [
      "types",
      "--exclude",
      "openapi",
    ]).result();
    expect(skipped.code, skipped.err).toBe(0);
    expect(requests).toBe(0);
    const result = await start(project.root, ["openapi"]).result();
    expect(result).toMatchObject({ code: 0, err: "" });
    expect(requests).toBe(1);
    const client = await readFile(
      join(
        project.root,
        "src/generated/backend-catalog/clients/getProducts.ts",
      ),
      "utf8",
    );
    expect(client).toContain("getProducts");
    const clientConfig = await readFile(
      join(project.root, "src/generated/backend-catalog/.kubb/config.ts"),
      "utf8",
    );
    expect(clientConfig).toContain("/catalog");
    expect(clientConfig).not.toContain(server.url.origin);
    expect(client).not.toContain(server.url.origin);
    const types = await start(project.root, ["types"]).result();
    expect(types.code, types.err).toBe(0);
    expect(requests).toBe(2);
    expect(await readdir(project.root)).not.toContain("dist");
  } finally {
    await project.close();
    await server.stop(true);
  }
});

test("build generates an imported client before compilation and schema failures stop the build", async () => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => Response.json(specification),
  });
  const project = await fixture(
    `
import { createOpenApiPlugin } from ${JSON.stringify(pluginEntry)};
export default {
  app: { scope: 'test', name: 'openapi-build' },
  federation: false,
  backends: [{ from: '/api', to: ${JSON.stringify(server.url.origin)} }],
  plugins: [createOpenApiPlugin({ schema: backend => backend.to + '/schema', outputDir: 'src/generated' })]
};`,
    'import { getProducts } from "./generated/backend-api/clients/getProducts"; document.body.textContent = String(getProducts);',
  );

  try {
    await writeFile(join(project.root, "package.json"), "{}");
    const built = await start(project.root, ["build"]).result();
    expect(built.code).toBe(0);
    expect(await Bun.file(join(project.root, "dist/index.html")).exists()).toBe(
      true,
    );
    server.reload({
      fetch: () => new Response("secret-response", { status: 500 }),
    });
    const failed = await start(project.root, [
      "build",
      "--out-dir",
      "failed-dist",
      "--debug",
    ]).result();
    expect(failed.code).toBe(1);
    expect(failed.err).toContain("OpenAPI /api");
    expect(failed.err).not.toContain("secret-response");
    expect(
      await Bun.file(join(project.root, "failed-dist/index.html")).exists(),
    ).toBe(false);
  } finally {
    await project.close();
    await server.stop(true);
  }
}, 30_000);
