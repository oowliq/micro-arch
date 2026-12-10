import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import {
  definePreset,
  type ChefConfigTransformer,
  type ChefConfigValues,
  type ChefPreset,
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

test("dev address inherits per field and transformers run before dev CLI overrides", async () => {
  const preset = definePreset({
    extends: { dev: { host: "127.0.0.1", port: 3100 } },
    dev: { port: 3200 },
    server: { host: "0.0.0.0", port: 8080 },
  });
  const config = await prepareChefConfig(
    {
      app,
      preset,
      dev: { host: undefined, port: 3300 },
      configTransformers: [
        (values: ChefConfigValues) => {
          expect(values.dev).toEqual({ host: "127.0.0.1", port: 3300 });
          return { ...values, dev: { ...values.dev, port: 3400 } };
        },
      ],
    },
    context,
  );
  expect(resolveChefConfig(config, {}, context).dev).toEqual({
    host: "127.0.0.1",
    port: 3400,
  });
  const resolved = resolveChefConfig(
    config,
    { port: 3500, host: undefined },
    context,
  );
  expect(resolved.dev).toEqual({ host: "127.0.0.1", port: 3500 });
  expect(resolved.server).toEqual({ host: "0.0.0.0", port: 8080 });
  expect(preset.dev.port).toBe(3200);
});

test("server modules append parent first and transformers can replace the final list", async () => {
  const preset = definePreset({
    extends: { server: { modules: ["@example/base/server"] } },
    server: { modules: ["@example/preset/headers", "@example/preset/routes"] },
  });
  const config = await prepareChefConfig(
    { app, preset, server: { modules: ["./server-extra.ts"] } },
    context,
  );
  const expected = [
    "@example/base/server",
    "@example/preset/headers",
    "@example/preset/routes",
    "./server-extra.ts",
  ];
  expect(config.server?.modules).toEqual(expected);
  const resolved = resolveChefConfig(config, {}, context);
  expect(resolved.server.modules).toEqual(expected);
  expect(Object.isFrozen(resolved.server.modules)).toBe(true);
  expect(preset.server.modules).toEqual(expected.slice(1, 3));

  const cleared = await prepareChefConfig(
    {
      app,
      preset,
      server: { modules: [] },
      configTransformers: [
        (values: ChefConfigValues) => {
          expect(values.server?.modules).toEqual(expected.slice(0, 3));
          return { ...values, server: { ...values.server, modules: [] } };
        },
      ],
    },
    context,
  );
  expect(resolveChefConfig(cleared, {}, context).server.modules).toEqual([]);
});

test("server modules reject non-list values and empty or non-string references", async () => {
  for (const modules of ["./server.ts", [""], ["   "], [42], [() => ({})]]) {
    await expect(
      prepareChefConfig({ app, server: { modules } }, context),
    ).rejects.toThrow("server.modules");
  }
});

test("preset inheritance composes settings and appends plugins and transformers parent first", async () => {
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
      preset: definePreset({
        extends: definePreset({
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
        app: { name: "presets" },
        server: { port: 4100 },
        plugins: [second],
        configTransformers: [record("second")],
        federation: { exposes: { "./new": "./new.ts" } },
      }),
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
  expect(config).not.toHaveProperty("preset");
  expect(config).not.toHaveProperty("extends");
  expect(config).not.toHaveProperty("configTransformers");
  expect(Object.isFrozen(first)).toBe(false);
});

test("transformers see defaults and may supply required fields and change plugins or federation", async () => {
  const added = { id: "added", apiVersion: 1 as const, setup() {} };
  const config = await prepareChefConfig(
    {
      preset: {},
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
  expect(resolveChefConfig(config, { port: 5000 }, context).dev.port).toBe(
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
      await prepareChefConfig({ app, preset: {} }, context),
    ),
  ).toEqual([]);
});

test("legacy preset arrays and transformer pipeline changes are explicit errors", async () => {
  for (const config of [
    { app, preset: [] },
    { app, presets: [] },
    { app, preset: { presets: [] } },
    { app, preset: { preset: {} } },
    { app, extends: {} },
    { app, preset: null },
    { app, preset: { extends: [] } },
    { app, preset: { extends: null } },
    { app, configTransformers: ["wrong"] },
    {
      app,
      configTransformers: [(config: object) => ({ ...config, preset: {} })],
    },
    {
      app,
      configTransformers: [(config: object) => ({ ...config, extends: {} })],
    },
    {
      app,
      preset: {},
      configTransformers: [
        (config: object) => ({ ...config, configTransformers: [] }),
      ],
    },
    {
      app,
      preset: {},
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
      { app, preset: {}, federation: false, plugins },
      context,
    );
    expect(() => resolveProjectPlugins(config)).toThrow();
  }
});

test("federation false resets the section before a later object enables it", async () => {
  const config = await prepareChefConfig(
    {
      app,
      preset: {
        extends: {
          extends: {
            federation: {
              exposes: { "./old": "./old.ts" },
              runtimePlugins: ["./old-runtime.ts"],
            },
          },
          federation: false,
        },
        federation: { remotes: ["@test/remote"] },
      },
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
        preset: {},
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
        preset: {},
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
        preset: {},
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

test("preset cycles are reported before transformers run", async () => {
  let calls = 0;
  const parent: ChefPreset = {
    configTransformers: [
      (config) => {
        calls += 1;
        return config;
      },
    ],
  };
  parent.extends = parent;
  await expect(
    prepareChefConfig({ app, preset: parent }, context),
  ).rejects.toThrow(/Цикл.*preset/);

  const child: ChefPreset = { extends: parent };
  parent.extends = child;
  await expect(
    prepareChefConfig({ app, preset: child }, context),
  ).rejects.toThrow(/Цикл.*preset/);
  expect(calls).toBe(0);
});

test("invalid inherited settings identify their path without leaking values", async () => {
  const error = await prepareChefConfig(
    { app, preset: { extends: { server: { port: "private-sentinel" } } } },
    context,
  ).catch((cause: unknown) => cause);

  expect(error).toBeInstanceOf(Error);
  expect(String(error)).toMatch(/preset\.extends\.server\.port/);
  expect(String(error)).not.toContain("private-sentinel");
});

test("deep preset inheritance is iterative and does not mutate reusable parents", async () => {
  const base = Object.freeze({ server: Object.freeze({ port: 4100 }) });
  let preset: ChefPreset = base;
  for (let index = 0; index < 12000; index += 1) {
    preset = { extends: preset };
  }
  const first = await prepareChefConfig(
    { app, preset, server: { port: 4200 } },
    context,
  );
  const second = await prepareChefConfig({ app, preset }, context);
  expect(first.server?.port).toBe(4200);
  expect(second.server?.port).toBe(4100);
  expect(base.server.port).toBe(4100);
});

test("non-configuration objects are rejected before transformers run", async () => {
  let calls = 0;
  const configTransformers: ChefConfigTransformer[] = [
    (config) => {
      calls += 1;
      return config;
    },
  ];
  for (const invalid of [
    Promise.resolve({ server: { port: 4100 } }),
    new Date(),
    new Map(),
    /preset/,
  ]) {
    await expect(
      prepareChefConfig({ app, preset: invalid, configTransformers }, context),
    ).rejects.toThrow(/preset/);
    await expect(
      prepareChefConfig(
        { app, preset: { extends: invalid }, configTransformers },
        context,
      ),
    ).rejects.toThrow(/preset\.extends/);
  }
  expect(calls).toBe(0);
});

test("transformers can edit nested settings without changing reusable parent presets", async () => {
  const plugin = { id: "custom", apiVersion: 1 as const, setup() {} };
  const configure = () => undefined;
  const base = definePreset({
    plugins: [plugin],
    rsbuild: { configure },
    server: { options: { nested: { label: "original" } } },
    federation: { exposes: { "./value": "./original.ts" } },
  });
  const changed = await prepareChefConfig(
    {
      app,
      preset: { extends: base },
      configTransformers: [
        (config: ChefConfigValues) => {
          if (config.federation !== false && config.federation?.exposes) {
            config.federation.exposes["./value"] = "./changed.ts";
          }
          return config;
        },
      ],
    },
    context,
  );
  const reused = await prepareChefConfig({ app, preset: base }, context);

  expect(changed.federation).toMatchObject({
    exposes: { "./value": "./changed.ts" },
  });
  expect(changed.server?.options).toEqual({ nested: { label: "original" } });
  expect(reused.federation).toMatchObject({
    exposes: { "./value": "./original.ts" },
  });
  expect(reused.server?.options).toEqual({ nested: { label: "original" } });
  expect(changed.plugins?.[0]).toBe(plugin);
  expect(changed.rsbuild?.configure).toBe(configure);
});

test("runtime config maps are replaced by presets and remain available to transformers", async () => {
  const prepared = await prepareChefConfig(
    {
      app,
      preset: { runtimeConfig: { old: "OLD_VALUE" } },
      runtimeConfig: { apiUrl: "APP_API_URL" },
      configTransformers: [
        (config: ChefConfigValues) => {
          expect(config.runtimeConfig).toEqual({ apiUrl: "APP_API_URL" });
          return { ...config, runtimeConfig: {} };
        },
      ],
    },
    context,
  );
  expect(resolveChefConfig(prepared, {}, context).runtimeConfig).toEqual({});
});
