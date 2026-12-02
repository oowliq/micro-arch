import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { prepareChefConfig } from "../src/configuration/transform";
import { resolveChefConfig } from "../src/configuration/resolve";
import {
  validateConfig,
  validateConfigInput,
  validateConfigValues,
} from "../src/configuration/validation";
import type {
  ChefConfigTransformer,
  ChefPreset,
} from "../src/configuration/types";

const context = {
  root: tmpdir(),
  configFile: "/chef.config.ts",
  command: "build",
  mode: "production",
  target: "standalone" as const,
  signal: new AbortController().signal,
  logger: { info() {}, warn() {}, error() {} },
};

const preset: ChefPreset = {
  app: {
    scope: "test",
    name: "attributes",
    attributes: { team: "catalog", empty: "", label: " Каталог " },
  },
  backends: [
    {
      from: "/api/",
      to: "http://localhost:8080",
      attributes: { service: "catalog-api" },
    },
  ],
  federation: {
    remotes: [
      "@test/plain",
      {
        name: "@test/widgets",
        entry: "/widgets/mf-manifest.json",
        attributes: { service: "widgets" },
      },
    ],
  },
};

test("attributes survive preset composition, transformers and immutable resolution", async () => {
  const transform: ChefConfigTransformer = (config) => {
    expect(config.app?.attributes?.team).toBe("catalog");
    expect(config.backends?.[0]?.attributes?.service).toBe("catalog-api");
    expect(config.federation).toMatchObject({
      remotes: ["@test/plain", { attributes: { service: "widgets" } }],
    });
    return {
      ...config,
      app: {
        ...config.app,
        attributes: { ...config.app?.attributes, team: "store" },
      },
    };
  };
  const prepared = await prepareChefConfig(
    { preset, configTransformers: [transform] },
    context,
  );
  const resolved = resolveChefConfig(prepared, {}, context);

  expect(resolved.app.attributes).toEqual({
    team: "store",
    empty: "",
    label: " Каталог ",
  });
  expect(resolved.backends[0]).toEqual({
    from: "/api",
    to: "http://localhost:8080",
    attributes: { service: "catalog-api" },
  });
  expect(resolved.federation).toMatchObject({
    remotes: [
      "@test/plain",
      {
        name: "@test/widgets",
        entry: "/widgets/mf-manifest.json",
        attributes: { service: "widgets" },
      },
    ],
  });
  expect(Object.isFrozen(resolved.app.attributes)).toBe(true);
  expect(Object.isFrozen(resolved.backends[0]?.attributes)).toBe(true);
  if (resolved.federation !== false) {
    const remote = resolved.federation.remotes?.[1];
    expect(typeof remote).toBe("object");
    if (typeof remote === "object") {
      expect(Object.isFrozen(remote.attributes)).toBe(true);
    }
  }
  expect(preset.app?.attributes?.team).toBe("catalog");
  expect(Object.isFrozen(preset.app?.attributes)).toBe(false);
});

test("app attributes replace the inherited dictionary and an empty dictionary clears it", async () => {
  for (const [attributes, expected] of [
    [undefined, { team: "catalog", empty: "", label: " Каталог " }],
    [{ region: "eu" }, { region: "eu" }],
    [{}, {}],
  ] as const) {
    const config = await prepareChefConfig(
      { preset, app: { attributes } },
      context,
    );
    expect(config.app?.attributes).toEqual(expected);
  }
});

test("all configuration stages reject non-string attribute values without exposing them", () => {
  const validators: readonly ((input: unknown) => void)[] = [
    validateConfigInput,
    validateConfigValues,
    validateConfig,
  ];

  for (const validate of validators) {
    for (const value of [
      42,
      true,
      null,
      undefined,
      ["private-sentinel"],
      { nested: "private-sentinel" },
    ]) {
      for (const [input, path] of [
        [
          {
            app: { scope: "test", name: "invalid", attributes: { tag: value } },
          },
          "app.attributes.tag",
        ],
        [
          {
            app: { scope: "test", name: "invalid" },
            backends: [
              {
                from: "/api",
                to: "http://localhost:8080",
                attributes: { tag: value },
              },
            ],
          },
          "backends.0.attributes.tag",
        ],
        [
          {
            app: { scope: "test", name: "invalid" },
            federation: {
              remotes: [
                {
                  name: "@test/remote",
                  entry: "/remote/mf-manifest.json",
                  attributes: { tag: value },
                },
              ],
            },
          },
          "federation.remotes.0.attributes.tag",
        ],
      ] as const) {
        expect(() => validate(input)).toThrow(path);
        try {
          validate(input);
        } catch (error) {
          expect(String(error)).not.toContain("private-sentinel");
        }
      }
    }
  }
});
