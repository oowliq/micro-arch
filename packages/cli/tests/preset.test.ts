import { expect, test } from "bun:test";
import { createRegistry, resolvePlugins, definePlugin } from "@micro-arch/core";
import { resolveServerProvider } from "@micro-arch/server";
import * as presets from "../src/preset";
import { resolveArchConfig, validateConfig } from "../src/config";
import { tmpdir } from "node:os";

const custom = definePlugin({ id: "custom", apiVersion: 1, setup() {} });
const extra = definePlugin({ id: "extra", apiVersion: 1, setup() {} });
const app = { scope: "test", name: "preset" };

test("preset accepts a plugin list and rejects the removed serverPlugin key", () => {
  expect(() => validateConfig({ app, preset: [custom] })).not.toThrow();
  expect(() => validateConfig({ app, serverPlugin: custom })).toThrow(
    /serverPlugin/,
  );

  for (const preset of [null, {}, false, () => [], [null]]) {
    expect(() => validateConfig({ app, preset })).toThrow(/preset/);
  }
});

test("default preset can be constructed without registry or CLI state", () => {
  const selected = presets.createDefaultPreset();

  expect(selected.map((plugin) => plugin.id)).toEqual([
    "arch:rsbuild",
    "arch:elysia",
    "arch:federation",
  ]);
});

test("custom and empty presets replace defaults and plugins extend the selection", () => {
  const select = presets.resolveProjectPlugins;

  expect(select({ app, preset: [custom], plugins: [extra] })).toEqual([
    custom,
    extra,
  ]);
  expect(select({ app, preset: [], plugins: [extra] })).toEqual([extra]);
  expect(select({ app, preset: [] })).toEqual([]);
});

test("preset plugin instances are excluded from frozen command configuration", () => {
  const preset = [custom];
  const resolved = resolveArchConfig(
    { app, preset },
    {},
    { root: tmpdir(), command: "dev", mode: "development" },
  );

  expect(resolved).not.toHaveProperty("preset");
  expect(Object.isFrozen(custom)).toBe(false);
  expect(Object.isFrozen(preset)).toBe(false);
});

test("default composition honors federation false and provides Elysia", async () => {
  const registry = createRegistry();
  const selected = presets.resolveProjectPlugins({
    app,
    federation: false,
    plugins: [extra],
  });

  expect(selected.map((plugin) => plugin.id)).toEqual([
    "arch:rsbuild",
    "arch:elysia",
    "extra",
  ]);

  for (const plugin of resolvePlugins(selected)) {
    plugin.setup(registry.api(plugin.id));
  }

  registry.seal();
  expect((await resolveServerProvider(registry)).id).toBe("arch:elysia");
});

test("preset and extra plugins share dependency and duplicate validation", () => {
  const dependent = definePlugin({
    id: "dependent",
    apiVersion: 1,
    requires: ["custom"],

    setup() {},
  });

  expect(
    resolvePlugins(
      presets.resolveProjectPlugins({
        app,
        preset: [dependent],
        plugins: [custom],
      }),
    ).map((plugin) => plugin.id),
  ).toEqual(["custom", "dependent"]);
  expect(() =>
    resolvePlugins(presets.resolveProjectPlugins({ app, preset: [dependent] })),
  ).toThrow(/custom/);
  expect(() =>
    resolvePlugins(
      presets.resolveProjectPlugins({
        app,
        preset: [custom],
        plugins: [custom],
      }),
    ),
  ).toThrow(/custom/);
});
