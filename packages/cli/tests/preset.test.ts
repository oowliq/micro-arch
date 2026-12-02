import { expect, test } from "bun:test";
import { createRegistry, resolvePlugins, definePlugin } from "@micro-chef/core";
import { resolveServerProvider } from "@micro-chef/server";
import { createDefaultPreset, resolveProjectPlugins } from "../src/preset";
import { prepareChefConfig } from "../src/configuration/transform";
import { resolveChefConfig } from "../src/configuration/resolve";
import { tmpdir } from "node:os";
import type { ChefConfigValues } from "../src/configuration/types";

const custom = definePlugin({ id: "custom", apiVersion: 1, setup() {} });
const app = { scope: "test", name: "preset" };
const context = {
  root: tmpdir(),
  configFile: "/chef.config.ts",
  command: "dev",
  mode: "development",
  target: "standalone" as const,
  signal: new AbortController().signal,
  logger: { info() {}, warn() {}, error() {} },
};

test("default preset is a configuration fragment and supplies the standard server", async () => {
  const preset = createDefaultPreset({ federation: false });
  expect(Array.isArray(preset)).toBe(false);
  const config = await prepareChefConfig({ app, preset }, context);
  const plugins = resolveProjectPlugins(config);
  expect(plugins.map((plugin) => plugin.id)).toEqual([
    "chef:rsbuild",
    "chef:elysia",
  ]);
  const registry = createRegistry();
  for (const plugin of resolvePlugins(plugins)) {
    plugin.setup(registry.api(plugin.id));
  }
  registry.seal();
  expect((await resolveServerProvider(registry)).id).toBe("chef:elysia");
});

test("resolved config excludes composition and does not freeze plugin instances", async () => {
  const config = await prepareChefConfig(
    { app, preset: { plugins: [custom] } },
    context,
  );
  const resolved = resolveChefConfig(config, {}, context);
  expect(resolved).not.toHaveProperty("preset");
  expect(resolved).not.toHaveProperty("configTransformers");
  expect(resolved).not.toHaveProperty("plugins");
  expect(Object.isFrozen(custom)).toBe(false);
});

test("plugins from presets and transformers share graph validation", async () => {
  const dependent = definePlugin({
    id: "dependent",
    apiVersion: 1,
    requires: ["custom"],
    setup() {},
  });
  const config = await prepareChefConfig(
    {
      app,
      preset: { plugins: [dependent] },
      configTransformers: [
        (config: ChefConfigValues) => ({
          ...config,
          plugins: [...(config.plugins ?? []), custom],
        }),
      ],
    },
    context,
  );
  expect(
    resolvePlugins(resolveProjectPlugins(config)).map((plugin) => plugin.id),
  ).toEqual(["custom", "dependent"]);
  expect(() => resolvePlugins([custom, custom])).toThrow(/custom/);
  expect(() => resolvePlugins([dependent])).toThrow(/custom/);
});

test("inherited plugins supplement the standard preset and duplicate ids remain errors", async () => {
  const preset = { extends: createDefaultPreset(), plugins: [custom] };
  const config = await prepareChefConfig({ app, preset }, context);
  expect(
    resolvePlugins(resolveProjectPlugins(config)).map((plugin) => plugin.id),
  ).toEqual(["chef:rsbuild", "chef:elysia", "chef:federation", "custom"]);
  const duplicate = await prepareChefConfig(
    { app, preset, plugins: [custom] },
    context,
  );
  expect(() => resolvePlugins(resolveProjectPlugins(duplicate))).toThrow(
    /custom/,
  );
});
