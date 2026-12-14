import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { resolveChefConfig, validateConfig } from "../src/config";
import { prepareChefConfig } from "../src/configuration/transform";
import { definePreset } from "../src/configuration/types";
import type { FederationOptions } from "@micro-chef/plugin-module-federation";

const app = { scope: "test", name: "runtime-plugins" };
const context = {
  root: tmpdir(),
  configFile: "/chef.config.ts",
  command: "build",
  mode: "production",
  target: "standalone" as const,
  signal: new AbortController().signal,
  logger: { info() {}, warn() {}, error() {} },
};

test("runtime plugins accept module references and option tuples without changing their order", () => {
  const runtimePlugins: FederationOptions["runtimePlugins"] = [
    "./src/runtime.ts",
    "@example/runtime-plugin",
    ["./other.ts", { enabled: true, nested: { retries: 2 }, paths: ["/api"] }],
  ];
  const config = resolveChefConfig(
    { app, federation: { runtimePlugins } },
    {},
    context,
  );

  expect(config.federation).toMatchObject({ runtimePlugins });
  expect(resolveChefConfig({ app }, {}, context).federation).toMatchObject({
    runtimePlugins: [],
  });
});

test("runtime plugins reject invalid references and tuples without printing option values", () => {
  for (const runtimePlugins of [
    "./runtime.ts",
    [""],
    ["   "],
    [42],
    [() => ({})],
    [{}],
    [["./runtime.ts"]],
    [["./runtime.ts", null]],
    [["./runtime.ts", []]],
    [["./runtime.ts", "private-sentinel"]],
    [["./runtime.ts", {}, "extra"]],
  ]) {
    const validate = () =>
      validateConfig({ app, federation: { runtimePlugins } });

    expect(validate).toThrow("federation.runtimePlugins");
    expect(validate).not.toThrow("private-sentinel");
  }
});

test("runtime options require JSON before cloning presets and after each transformer", async () => {
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  for (const value of [
    cycle,
    () => 1,
    1n,
    undefined,
    NaN,
    Infinity,
    -0,
    new Date(),
    { [Symbol("key")]: 1 },
    JSON.parse('{"__proto__":1}'),
  ]) {
    const federation = {
      runtimePlugins: [
        ["./runtime.ts", { nested: { value, label: "private-sentinel" } }],
      ],
    };
    for (const input of [
      { app, preset: { federation } },
      { app, configTransformers: [() => ({ app, federation })] },
    ]) {
      const prepared = prepareChefConfig(input, context);
      await expect(prepared).rejects.toThrow("federation.runtimePlugins.0.1");
      await expect(prepared).rejects.not.toThrow("private-sentinel");
    }
  }
});

test("runtime plugin lists inherit, replace and clear without mutating preset options", async () => {
  const preset = definePreset({
    extends: { federation: { runtimePlugins: ["./parent.ts"] } },
    federation: { runtimePlugins: [["./child.ts", { enabled: true }]] },
  });
  const inherited = await prepareChefConfig({ app, preset }, context);
  expect(inherited.federation).toMatchObject({
    runtimePlugins: preset.federation.runtimePlugins,
  });

  for (const runtimePlugins of [["./project.ts"], []]) {
    const config = await prepareChefConfig(
      { app, preset, federation: { runtimePlugins } },
      context,
    );
    expect(resolveChefConfig(config, {}, context).federation).toMatchObject({
      runtimePlugins,
    });
  }

  if (!inherited.federation) {
    throw new Error("Expected enabled federation");
  }
  const inheritedPlugin = inherited.federation.runtimePlugins?.[0];
  if (!Array.isArray(inheritedPlugin)) {
    throw new Error("Expected the inherited runtime plugin tuple");
  }
  inheritedPlugin[1].enabled = false;
  expect(preset.federation.runtimePlugins[0][1]).toEqual({ enabled: true });
});
