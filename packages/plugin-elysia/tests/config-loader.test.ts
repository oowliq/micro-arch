import { expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findServerModule, loadServerModules } from "../src/server-module";
import { createApplication } from "../src/application";

const context = {
  command: "dev" as const,
  mode: "development",
  options: { label: "resolved" },
  logger: { info() {}, warn() {}, error() {} },
};

test("optional server config preserves its module imports and receives resolved options", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef server config "));
  try {
    expect(await loadServerModules(root)).toEqual([]);
    await writeFile(
      join(root, "message.ts"),
      "export const message='closure';",
    );
    await writeFile(
      join(root, "chef.server.ts"),
      `
      import {message} from './message';
      export default {routes(app,context){return app.get('/test',()=>message+':'+context.options.label);}};
    `,
    );
    const app = await createApplication(await loadServerModules(root), context);
    expect(
      await (await app.handle(new Request("http://localhost/test"))).text(),
    ).toBe("closure:resolved");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("server config discovery rejects directories and broken links", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef server invalid "));
  const filename = join(root, "chef.server.ts");
  try {
    await mkdir(filename);
    await expect(findServerModule(root)).rejects.toThrow("chef.server.ts");
    await rm(filename, { recursive: true });
    await symlink(join(root, "missing.ts"), filename, "file");
    await expect(findServerModule(root)).rejects.toThrow("chef.server.ts");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("server config loading reports invalid exports and import failures", async () => {
  for (const source of [
    "export default [];",
    "export default new Map();",
    "export default new (class { configure() {} })();",
    "export default {routes:42};",
    "export default {routes(){},unknown:true};",
    "throw new Error('module import failed');",
  ]) {
    const root = await mkdtemp(join(tmpdir(), "chef server export "));
    try {
      await writeFile(join(root, "chef.server.ts"), source);
      await expect(loadServerModules(root)).rejects.toThrow("chef.server.ts");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test("server routes cannot return a different object or take ownership of listen", async () => {
  await expect(
    createApplication({ routes: () => ({}) } as never, context),
  ).rejects.toThrow("Elysia");
  let listening: import("elysia").Elysia | undefined;
  await expect(
    createApplication(
      {
        routes(app) {
          listening = app;
          app.listen({ hostname: "127.0.0.1", port: 0 });
        },
      },
      context,
    ),
  ).rejects.toThrow("listen");
  expect(listening?.server).toBeNull();
});
