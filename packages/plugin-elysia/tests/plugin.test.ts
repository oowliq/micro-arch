import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { createRegistry, resolvePlugins } from "@micro-chef/core";
import { resolveServerProvider } from "@micro-chef/server";
import { createElysiaPlugin } from "../src/index";

test("Elysia registers a server provider through the Chef plugin lifecycle", async () => {
  const registry = createRegistry();

  for (const plugin of resolvePlugins([createElysiaPlugin()])) {
    expect(plugin.setup(registry.api(plugin.id))).toBeUndefined();
  }

  registry.seal();
  const provider = await resolveServerProvider(registry);

  expect(provider.id).toBe("chef:elysia");
  expect(provider.reservedOutputPaths).toEqual(["server"]);
  await expect(
    provider.preview({
      outputDirectory: import.meta.dir,
      overrides: {},
      signal: new AbortController().signal,
    }),
  ).rejects.toThrow(/Сначала выполните chef build/);
});

test("Elysia loads the server module before starting compiler middleware", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef-dev-config-"));
  try {
    await writeFile(
      join(root, "chef.server.ts"),
      "export default {routes(app,context){throw new Error('module:'+context.options.label);}};",
    );
    const registry = createRegistry();
    const plugin = createElysiaPlugin();
    plugin.setup(registry.api(plugin.id));
    registry.seal();
    const provider = await resolveServerProvider(registry);
    await expect(
      provider.startDev({
        root,
        server: { host: "127.0.0.1", port: 4321 },
        context: {
          command: "dev",
          mode: "development",
          options: { label: "resolved" },
          logger: { info() {}, warn() {}, error() {} },
        },
        bridge: {
          middlewares() {},
          connectWebSocket() {
            throw new Error("routes was ignored");
          },
          async afterListen() {},
        },
        websocketPath: "/hmr",
      }),
    ).rejects.toThrow("module:resolved");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("preview does not start the artifact after cancellation during import", async () => {
  const root = await mkdtemp(join(tmpdir(), "chef-preview-cancel-"));

  try {
    await mkdir(join(root, "server"));
    const marker = join(root, "started");

    await writeFile(
      join(root, "server/index.js"),
      `
      await Bun.sleep(20);
      export async function start() {
        await Bun.write(${JSON.stringify(marker)}, "started");
        return { async close() {} };
      }
    `,
    );
    const registry = createRegistry();
    const plugin = createElysiaPlugin();

    plugin.setup(registry.api(plugin.id));
    const provider = await resolveServerProvider(registry);
    const controller = new AbortController();
    const input = {
      outputDirectory: root,
      overrides: {},
      signal: controller.signal,
    };
    const running = provider.preview(input);

    controller.abort(new Error("cancelled"));
    await expect(running).rejects.toBe(controller.signal.reason);
    expect(await Bun.file(marker).exists()).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
