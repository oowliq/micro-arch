import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import {
  definePreset,
  type ChefConfigTransformer,
  type ChefConfigValues,
} from "../src/configuration/types";
import { prepareChefConfig } from "../src/configuration/transform";
import { resolveChefConfig } from "../src/configuration/resolve";
import { resolveProjectPlugins } from "../src/preset";

const context = {
  root: tmpdir(),
  configFile: "/chef.config.ts",
  command: "dev",
  mode: "development",
  target: "standalone" as const,
  signal: new AbortController().signal,
  logger: { info() {}, warn() {}, error() {} },
};
const app = { scope: "test", name: "presets" };

test("presets compose known sections and append plugins and transformers in order", async () => {
  const events: string[] = [];
  const first = { id: "first", apiVersion: 1 as const, setup() {} };
  const second = { id: "second", apiVersion: 1 as const, setup() {} };
  const third = { id: "third", apiVersion: 1 as const, setup() {} };
  const record =
    (name: string): ChefConfigTransformer =>
    (config) => {
      events.push(name);
      return config;
    };
  const config = await prepareChefConfig(
    {
      presets: [
        definePreset({
          app: { scope: "test" },
          server: { host: "127.0.0.1", port: 4000 },
          backends: [{ from: "/old", to: "http://old.test" }],
          plugins: [first],
          configTransformers: [record("first")],
          federation: {
            exposes: { "./old": "./old.ts" },
            shared: { react: { singleton: true } },
          },
        }),
        definePreset({
          app: { name: "presets" },
          server: { port: 4100 },
          plugins: [second],
          configTransformers: [record("second")],
          federation: { exposes: { "./new": "./new.ts" } },
        }),
      ],
      server: { port: 4200, host: undefined },
      backends: [],
      plugins: [third],
      configTransformers: [record("project")],
    },
    context,
  );

  expect(events).toEqual(["first", "second", "project"]);
  expect(config.app).toEqual({ ...app, entry: "./src/index.ts" });
  expect(config.server).toMatchObject({ host: "127.0.0.1", port: 4200 });
  expect(config.backends).toEqual([]);
  expect(config.plugins).toEqual([first, second, third]);
  expect(config.federation).toMatchObject({
    exposes: { "./new": "./new.ts" },
    shared: { react: { singleton: true } },
  });
  expect(config).not.toHaveProperty("presets");
  expect(config).not.toHaveProperty("configTransformers");
  expect(Object.isFrozen(first)).toBe(false);
});

test("transformers see defaults and may supply required fields and change plugins or federation", async () => {
  const added = { id: "added", apiVersion: 1 as const, setup() {} };
  const config = await prepareChefConfig(
    {
      presets: [],
      federation: false,
      configTransformers: [
        async (config: ChefConfigValues) => {
          expect(config.server).toMatchObject({
            port: 3000,
            host: "localhost",
          });
          return { ...config, app, federation: {}, plugins: [added] };
        },
      ],
    },
    context,
  );
  expect(resolveProjectPlugins(config).map((plugin) => plugin.id)).toEqual([
    "added",
  ]);
  expect(resolveChefConfig(config, { port: 5000 }, context).server.port).toBe(
    5000,
  );
});

test("standard preset respects final federation selection and explicit empty presets", async () => {
  const config = await prepareChefConfig(
    {
      app,
      configTransformers: [
        (config: ChefConfigValues) => ({ ...config, federation: false }),
      ],
    },
    context,
  );
  expect(resolveProjectPlugins(config).map((plugin) => plugin.id)).toEqual([
    "chef:rsbuild",
    "chef:elysia",
  ]);
  expect(
    resolveProjectPlugins(
      await prepareChefConfig({ app, presets: [] }, context),
    ),
  ).toEqual([]);
});

test("nested presets, old preset and transformer pipeline changes are explicit errors", async () => {
  for (const config of [
    { app, preset: [] },
    { app, presets: [{ presets: [] }] },
    { app, configTransformers: ["wrong"] },
    {
      app,
      presets: [],
      configTransformers: [
        (config: object) => ({ ...config, configTransformers: [] }),
      ],
    },
    {
      app,
      presets: [],
      configTransformers: [(config: object) => ({ ...config, presets: [] })],
    },
  ]) {
    await expect(prepareChefConfig(config, context)).rejects.toThrow();
  }
});

test("disabling federation does not hide invalid plugin registrations", async () => {
  const federation = { id: "chef:federation", apiVersion: 1, setup() {} };
  for (const plugins of [
    [federation, federation],
    [{ ...federation, apiVersion: 999 }],
    [{ ...federation, requires: ["missing"] }],
  ]) {
    const config = await prepareChefConfig(
      { app, presets: [], federation: false, plugins },
      context,
    );
    expect(() => resolveProjectPlugins(config)).toThrow();
  }
});

test("federation false resets the section before a later object enables it", async () => {
  const config = await prepareChefConfig(
    {
      app,
      presets: [
        { federation: { exposes: { "./old": "./old.ts" } } },
        { federation: false },
        { federation: { remotes: ["@test/remote"] } },
      ],
    },
    context,
  );
  expect(config.federation).toEqual({ remotes: ["@test/remote"] });
});

test("cancellation stops the pipeline and errors never include external secrets", async () => {
  const controller = new AbortController();
  let ran = false;
  await expect(
    prepareChefConfig(
      {
        app,
        presets: [],
        configTransformers: [
          (config: ChefConfigValues) => {
            controller.abort(new Error("cancelled"));
            return config;
          },
          (config: ChefConfigValues) => {
            ran = true;
            return config;
          },
        ],
      },
      { ...context, signal: controller.signal },
    ),
  ).rejects.toThrow("cancelled");
  expect(ran).toBe(false);
  await expect(
    prepareChefConfig(
      {
        app,
        presets: [],
        configTransformers: [
          function resolveEndpoints() {
            throw new Error("private-sentinel");
          },
        ],
      },
      context,
    ),
  ).rejects.toThrow("resolveEndpoints");
  try {
    await prepareChefConfig(
      {
        app,
        presets: [],
        configTransformers: [
          () => {
            throw new Error("private-sentinel");
          },
        ],
      },
      context,
    );
  } catch (error) {
    expect(String(error)).not.toContain("private-sentinel");
    expect((error as Error).cause).toBeUndefined();
  }
});
