import { expect, test } from "bun:test";
import { fixture, start, ready, stop, bin } from "./support";
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const typeScriptPackage = dirname(
  fileURLToPath(import.meta.resolve("typescript/package.json")),
);

async function addTypeScript(root: string) {
  await mkdir(join(root, "node_modules"), { recursive: true });
  await symlink(
    typeScriptPackage,
    join(root, "node_modules/typescript"),
    "junction",
  );
  await writeFile(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "Preserve",
        moduleResolution: "Bundler",
        strict: true,
        noEmit: true,
        paths: { "*": ["./@mf-types/*"] },
      },
      include: ["src"],
    }),
  );
}

test("standalone types generates declarations while preserving output and overriding automatic disable", async () => {
  const project = await fixture(
    `export default {
    app: { scope: "test", name: "producer" },
    federation: { exposes: { "./value": "./src/index.ts" } },
    rsbuild: { configure() { throw new Error("Builder must not run"); } }
  }`,
    'import styles from "./card.module.scss"; export const value = (name: string): string => styles.card + name;',
  );

  try {
    await addTypeScript(project.root);
    await writeFile(
      join(project.root, "src/card.module.scss"),
      ".card { color: red }",
    );
    await mkdir(join(project.root, "dist"));
    await writeFile(join(project.root, "dist/keep.txt"), "keep");
    await writeFile(join(project.root, ".env"), "CHEF_TYPES_DISABLED=true\n");
    const generated = await start(project.root, ["types"]).result();
    expect(generated).toMatchObject({ code: 0 });
    expect(
      await Bun.file(join(project.root, "dist/@mf-types.zip")).exists(),
    ).toBe(true);
    expect(
      await Bun.file(join(project.root, "dist/@mf-types.d.ts")).text(),
    ).toContain("value");
    expect(await Bun.file(join(project.root, "dist/keep.txt")).text()).toBe(
      "keep",
    );
    expect(await Bun.file(join(project.root, "dist/index.html")).exists()).toBe(
      false,
    );
    expect(
      await Bun.file(join(project.root, "dist/mf-manifest.json")).exists(),
    ).toBe(false);
  } finally {
    await project.close();
  }
}, 30000);

test("build publishes types and consumers download scoped declarations using typesOrigin", async () => {
  const port = 31973;
  const origin = `http://127.0.0.1:${port}`;
  const producer = await fixture(
    `export default {
    app: { scope: "test", name: "producer" },
    basePath: "/test-producer",
    server: { host: "127.0.0.1", port: ${port} },
    federation: { exposes: { "./value": "./src/index.ts" } }
  }`,
    "export const value = (name: string): string => name;",
  );
  const consumer = await fixture(
    `export default {
    app: { scope: "test", name: "consumer" },
    federation: { typesOrigin: process.env.TYPES_ORIGIN, remotes: [{ name: "@test/producer" }] }
  }`,
    'import { value } from "@test/producer/value"; const greeting: string = value("world");',
  );
  let preview: ReturnType<typeof start> | undefined;

  try {
    await addTypeScript(producer.root);
    await addTypeScript(consumer.root);
    const built = await start(producer.root, ["build"]).result();
    expect(built).toMatchObject({ code: 0 });
    preview = start(producer.root, ["preview"]);
    await ready(port, preview, "/test-producer/");
    const manifest = await (
      await fetch(`${origin}/test-producer/mf-manifest.json`)
    ).json();
    expect(manifest.metaData.types.zip).toBe("@mf-types.zip");
    const declarations = await fetch(`${origin}/test-producer/@mf-types.d.ts`);
    expect(await declarations.text()).toContain("value");
    await writeFile(join(consumer.root, ".env"), `TYPES_ORIGIN=${origin}\n`);
    const downloaded = await start(consumer.root, ["types"]).result();
    expect(downloaded).toMatchObject({ code: 0 });
    expect(
      await Bun.file(
        join(consumer.root, "@mf-types/@test/producer/value.d.ts"),
      ).exists(),
    ).toBe(true);
    const checked = Bun.spawn(
      [
        process.execPath,
        join(typeScriptPackage, "bin/tsc"),
        "--noEmit",
        "-p",
        consumer.root,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(await checked.exited).toBe(0);
    await writeFile(
      join(consumer.root, "src/index.ts"),
      'import { value } from "@test/producer/value"; value(42);',
    );
    const invalid = Bun.spawn(
      [
        process.execPath,
        join(typeScriptPackage, "bin/tsc"),
        "--noEmit",
        "-p",
        consumer.root,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(await invalid.exited).not.toBe(0);
    expect(await new Response(invalid.stdout).text()).toContain("number");
    await rm(join(consumer.root, "@mf-types"), { recursive: true });
    const automatic = await start(consumer.root, ["build"]).result();
    expect(automatic).toMatchObject({ code: 0 });
    expect(
      await Bun.file(
        join(consumer.root, "@mf-types/@test/producer/value.d.ts"),
      ).exists(),
    ).toBe(true);
  } finally {
    if (preview) {
      await stop(preview);
    }
    await consumer.close();
    await producer.close();
  }
}, 30000);

test("standalone types fails for missing origins and unavailable archives", async () => {
  const project = await fixture(
    `export default { app: { scope: "test", name: "types" }, federation: { remotes: ["@test/missing"] } }`,
  );
  let server: ReturnType<typeof Bun.serve> | undefined;

  try {
    const missingOrigin = await start(project.root, ["types"]).result();
    expect(missingOrigin.code).toBe(1);
    expect(missingOrigin.err).toContain("federation.typesOrigin");
    server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () => new Response("missing", { status: 404 }),
    });
    await writeFile(
      join(project.root, "chef.config.ts"),
      `export default { app: { scope: "test", name: "types" }, federation: { remotes: [{ name: "@test/missing", entry: "http://127.0.0.1:${server.port}/mf-manifest.json" }] } }`,
    );
    const unavailable = await start(project.root, ["types"]).result();
    expect(unavailable.code).toBe(1);
    expect(unavailable.err).toContain("@test/missing");
    expect(unavailable.out).not.toContain("обновлены");
  } finally {
    server?.stop(true);
    await project.close();
  }
}, 15000);

test("types command is lazy in help and runs without a builder or server", async () => {
  const project = await fixture(`export default {
    app: { scope: "test", name: "types" },
    rsbuild: { configure() { throw new Error("Builder must not run"); } }
  }`);

  try {
    const help = await start(project.root, ["types", "--help"]).result();
    expect(help.code).toBe(0);
    expect(help.out).toContain("типы");
    const generated = await start(project.root, ["types"]).result();
    expect(generated.code).toBe(0);
    expect(await Bun.file(`${project.root}/dist/index.html`).exists()).toBe(
      false,
    );
  } finally {
    await project.close();
  }
});

test("automatic types honors env without requests while explicit types still downloads", async () => {
  let requests = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      requests += 1;
      return new Response("missing", { status: 404 });
    },
  });
  const project = await fixture(
    `export default {
    app: { scope: "test", name: "disabled" },
    federation: { exposes: { "./value": "./src/index.ts" }, remotes: [{ name: "@test/missing", entry: "http://127.0.0.1:${server.port}/mf-manifest.json" }] }
  }`,
    "export const value = 42;",
  );

  try {
    await addTypeScript(project.root);
    for (const disabled of ["1", "true"]) {
      await writeFile(
        join(project.root, ".env"),
        `CHEF_TYPES_DISABLED=${disabled}\n`,
      );
      expect(await start(project.root, ["build"]).result()).toMatchObject({
        code: 0,
      });
      expect(
        await Bun.file(join(project.root, "dist/@mf-types.zip")).exists(),
      ).toBe(false);
      expect(requests).toBe(0);
    }
    expect(await start(project.root, ["types"]).result()).toMatchObject({
      code: 1,
    });
    expect(requests).toBeGreaterThan(0);
    await writeFile(join(project.root, ".env"), "CHEF_TYPES_DISABLED=false\n");
    const built = await start(project.root, ["build"]).result();
    expect(built).toMatchObject({ code: 0 });
    expect(built.err).toContain("WARN");
    expect(
      await Bun.file(join(project.root, "dist/@mf-types.zip")).exists(),
    ).toBe(true);
  } finally {
    server.stop(true);
    await project.close();
  }
}, 30000);

test("dev serves generated type assets and types supports root outside cwd", async () => {
  const project = await fixture(
    `export default {
    app: { scope: "test", name: "devtypes" },
    dev: { host: "127.0.0.1", port: 31972 }, server: { host: "127.0.0.1", port: 31972 },
    federation: { exposes: { "./value": "./src/index.ts" } }
  }`,
    "export const value = 42;",
  );
  let development: ReturnType<typeof start> | undefined;

  try {
    await addTypeScript(project.root);
    const standalone = Bun.spawn(
      [process.execPath, "--no-env-file", bin, "types", "--root", project.root],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(await standalone.exited).toBe(0);
    development = start(project.root, ["dev"]);
    await ready(31972, development, "/mf-manifest.json");
    const manifest = await (
      await fetch("http://127.0.0.1:31972/mf-manifest.json")
    ).json();
    expect(manifest.metaData.types.zip).toBe("@mf-types.zip");
    const archive = await fetch("http://127.0.0.1:31972/@mf-types.zip");
    expect(archive.ok).toBe(true);
    expect((await archive.arrayBuffer()).byteLength).toBeGreaterThan(0);
  } finally {
    if (development) {
      await stop(development);
    }
    await project.close();
  }
}, 30000);

test("dev downloads types through devOrigin with explicit typesOrigin taking precedence", async () => {
  const producer = await fixture(
    `export default {
    app: { scope: "test", name: "proxytypes" },
    federation: { exposes: { "./value": "./src/index.ts" } }
  }`,
    "export const value = (name: string): string => name;",
  );
  const projects = [producer];
  const requests: string[][] = [[], []];
  const servers: ReturnType<typeof Bun.serve>[] = [];
  let development: ReturnType<typeof start> | undefined;

  try {
    await addTypeScript(producer.root);
    expect(await start(producer.root, ["build"]).result()).toMatchObject({
      code: 0,
    });
    for (const recorded of requests) {
      servers.push(
        Bun.serve({
          hostname: "127.0.0.1",
          port: 0,
          fetch(request) {
            const path = new URL(request.url).pathname;
            recorded.push(path);
            return new Response(
              Bun.file(
                join(producer.root, "dist", path.split("/").at(-1) ?? ""),
              ),
            );
          },
        }),
      );
    }

    for (const explicit of [false, true]) {
      requests.forEach((recorded) => {
        recorded.length = 0;
      });
      const consumer = await fixture(`export default {
        app: { scope: "test", name: "consumer" },
        dev: { host: "127.0.0.1", port: 31964 }, server: { host: "127.0.0.1", port: 31964 },
        federation: {
          devOrigin: "http://127.0.0.1:${servers[0].port}",
          ${explicit ? `typesOrigin: "http://127.0.0.1:${servers[1].port}",` : ""}
          remotes: ["@test/proxytypes"]
        }
      }`);
      projects.push(consumer);
      development = start(consumer.root, ["dev"]);
      await ready(31964, development);
      const declaration = join(
        consumer.root,
        "@mf-types/@test/proxytypes/value.d.ts",
      );
      expect(await Bun.file(declaration).exists()).toBe(true);
      expect(requests[explicit ? 1 : 0]).toContain(
        "/test-proxytypes/mf-manifest.json",
      );
      expect(requests[explicit ? 0 : 1]).toEqual([]);
      expect(await stop(development)).toMatchObject({
        code: process.platform === "win32" ? expect.any(Number) : 143,
      });
      development = undefined;
    }
  } finally {
    if (development) {
      await stop(development);
    }
    for (const server of servers) {
      server.stop(true);
    }
    for (const project of projects) {
      await project.close();
    }
  }
}, 30000);
