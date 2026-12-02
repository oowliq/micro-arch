import { expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findServerConfig, loadServerConfig } from "../src/config-loader";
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
    expect(await loadServerConfig(root)).toBeUndefined();
    await writeFile(
      join(root, "message.ts"),
      "export const message='closure';",
    );
    await writeFile(
      join(root, "chef.server.config.ts"),
      `
      import {message} from './message';
      export default {configure(app,context){return app.get('/test',()=>message+':'+context.options.label);}};
    `,
    );
    const app = await createApplication(await loadServerConfig(root), context);
    expect(
      await (await app.handle(new Request("http://localhost/test"))).text(),
    ).toBe("closure:resolved");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("server config discovery rejects directories and broken links", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef server invalid "));
  const filename = join(root, "chef.server.config.ts");
  try {
    await mkdir(filename);
    await expect(findServerConfig(root)).rejects.toThrow(
      "chef.server.config.ts",
    );
    await rm(filename, { recursive: true });
    await symlink(join(root, "missing.ts"), filename, "file");
    await expect(findServerConfig(root)).rejects.toThrow(
      "chef.server.config.ts",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("server config loading reports invalid exports and import failures", async () => {
  for (const source of [
    "export default {};",
    "export default {configure:42};",
    "export default {configure(){},unknown:true};",
    "throw new Error('module import failed');",
  ]) {
    const root = await mkdtemp(join(tmpdir(), "chef server export "));
    try {
      await writeFile(join(root, "chef.server.config.ts"), source);
      await expect(loadServerConfig(root)).rejects.toThrow(
        "chef.server.config.ts",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test("server configure cannot return a different object or take ownership of listen", async () => {
  await expect(
    createApplication({ configure: () => ({}) } as never, context),
  ).rejects.toThrow("Elysia");
  let listening: import("elysia").Elysia | undefined;
  await expect(
    createApplication(
      {
        configure(app) {
          listening = app;
          app.listen({ hostname: "127.0.0.1", port: 0 });
        },
      },
      context,
    ),
  ).rejects.toThrow("listen");
  expect(listening?.server).toBeNull();
});
