import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Elysia } from "elysia";
import { createApplication } from "../src/application";
import {
  collectExcludedAssets,
  findServerModule,
  loadServerModules,
  validateServerModule,
} from "../src/server-module";

const context = {
  command: "dev" as const,
  mode: "development",
  options: {},
  logger: { info() {}, warn() {}, error() {} },
};

test("asset exclusions compose across server modules and reject invalid lists", () => {
  const names = collectExcludedAssets(
    [
      { excludeAssets: () => ["index.html"] },
      {},
      { excludeAssets: (command) => [`${command}.js`] },
    ],
    "preview",
  );
  expect(names).toEqual(["index.html", "preview.js"]);

  for (const invalid of ["index.html", [42]]) {
    const module: unknown = { excludeAssets: () => invalid };
    validateServerModule(module);
    expect(() => collectExcludedAssets([module], "start")).toThrow(
      "excludeAssets",
    );
  }
});

test("server module discovery rejects the obsolete filename even beside a new module", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef module "));
  try {
    await writeFile(join(root, "chef.server.ts"), "export default {};");
    expect(await loadServerModules(root)).toEqual([{}]);
    await writeFile(join(root, "chef.server.config.ts"), "export default {};");
    await expect(findServerModule(root)).rejects.toThrow("переименуйте");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

for (const basePath of ["", "/app"]) {
  test(`setup affects builtins while routes retain local scope at '${basePath}'`, async () => {
    const calls: string[] = [];
    let root: Elysia | undefined;
    const app = await createApplication(
      {
        async setup(server) {
          root = server;
          return server
            .onAfterHandle(({ set }) => {
              set.headers["x-root"] = "yes";
            })
            .onStart(() => {
              calls.push("start");
            })
            .onStop(() => {
              calls.push("stop");
            });
        },
        async routes(routes) {
          return routes
            .onBeforeHandle(({ set }) => {
              set.headers["x-route"] = "yes";
            })
            .get("/api", () => "api");
        },
      },
      context,
      undefined,
      basePath,
    );
    expect(root).toBe(app);
    app.get(`${basePath}/font.woff2`, () => new Response("font"));
    app.listen({ hostname: "127.0.0.1", port: 0 });
    try {
      const origin = `http://127.0.0.1:${app.server?.port}`;
      const api = await fetch(`${origin}${basePath}/api`);
      const font = await fetch(`${origin}${basePath}/font.woff2`);
      expect(await api.text()).toBe("api");
      expect(await font.text()).toBe("font");
      expect(api.headers.get("x-root")).toBe("yes");
      expect(font.headers.get("x-root")).toBe("yes");
      expect(api.headers.get("x-route")).toBe("yes");
      expect(font.headers.has("x-route")).toBe(false);
    } finally {
      await app.stop(true);
    }
    expect(calls).toEqual(["start", "stop"]);
  });
}

test("setup rejects a prefixed root", async () => {
  await expect(
    createApplication(
      {
        setup: () => new Elysia({ prefix: "/hidden" }),
      },
      context,
    ),
  ).rejects.toThrow("prefix");
});
