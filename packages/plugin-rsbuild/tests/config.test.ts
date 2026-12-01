import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "bun:test";
import { createRegistry } from "@micro-chef/core";
import { composeConfig } from "../src/backend";

const root = join(tmpdir(), "chef backend root");
const ctx = (extra: object = {}): import("../src/config").BuildContext => ({
  root,
  command: "build",
  mode: "production",
  app: { scope: "test", name: "x" },
  config: {
    basePath: "",
    app: { scope: "test", name: "x", entry: join(root, "src/index.ts") },
    server: { port: 3000, host: "localhost" },
    output: { dir: join(root, "dist"), assetPrefix: "auto" },
    rsbuild: {},
  },
  signal: new AbortController().signal,
  logger: console,

  onDispose() {},

  extensions: createRegistry(),
  overrides: {},
  ...extra,
});

test("backend maps strict port, production mode and public env only", async () => {
  const c = await composeConfig(ctx());

  expect(c.server?.strictPort).toBe(true);
  expect(c.server?.base).toBe("/");
  expect(c.server?.cors).toEqual({ origin: [] });
  expect(c.mode).toBe("production");
});
test("configure cannot override explicit port or root", async () => {
  const c = ctx();

  c.overrides = { port: 3000 };
  c.config.rsbuild.configure = (config) => {
    config.server = { ...config.server, port: 4000 };
  };
  await expect(composeConfig(c)).rejects.toThrow(/port/);
});

test("configuration callbacks cannot access mutable registry internals", async () => {
  const c = ctx();

  c.config.rsbuild.configure = (_config, context) => {
    expect("registry" in context).toBe(false);
    expect("extensions" in context).toBe(false);
    expect("overrides" in context).toBe(false);
  };
  await composeConfig(c);
});

test("backend includes React support without project configuration", async () => {
  const config = await composeConfig(ctx());
  const plugins = await Promise.all(config.plugins ?? []);

  expect(
    plugins.some(
      (plugin) =>
        plugin && !Array.isArray(plugin) && plugin.name === "rsbuild:react",
    ),
  ).toBe(true);
});
