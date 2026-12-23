import { ChefError } from "@micro-chef/core";
import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../src/application/run";
import { resolveChefConfig } from "../src/configuration/resolve";
import { prepareChefConfig } from "../src/configuration/transform";
import { resolveProjectPlugins } from "../src/preset";
import type {
  ChefConfig,
  ChefConfigTransformContext,
  ResolvedChefConfig,
} from "../src/configuration/types";

const app = { scope: "test", name: "transform" };

async function runProject(args: string[], config: ChefConfig) {
  const root = await mkdtemp(join(tmpdir(), "chef transform "));
  const messages: string[] = [];
  try {
    await writeFile(join(root, "chef.config.ts"), "export default {};");
    const code = await runCli([...args, "--root", root], {
      version: "test",
      prepare: (_loaded, context) => prepareChefConfig(config, context),
      resolve: resolveChefConfig,
      plugins: resolveProjectPlugins,
      logger: {
        info: (message) => messages.push(message),
        warn: (message) => messages.push(message),
        error: (message, fields) => {
          messages.push(message);
          if (fields?.error) {
            messages.push(
              String(fields.error.stack),
              String(fields.error.cause),
            );
          }
        },
      },
    });
    return { code, messages: messages.join("\n"), root };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("every project command transforms before setup and help never loads a handler", async () => {
  for (const args of [
    ["inspect"],
    ["inspect", "--help"],
    ["help", "--project"],
  ]) {
    const events: string[] = [];
    let received: ChefConfigTransformContext | undefined;
    const result = await runProject(
      [...args, "--mode", "staging", "--target", "kubernetes"],
      {
        app,
        preset: {},
        backends: [{ from: "/api", to: "{{BACKEND}}" }],
        configTransformers: [
          async (config, context) => {
            received = context;
            events.push("transform");
            return {
              ...config,
              backends: [{ from: "/api", to: "https://resolved.test/v1" }],
              plugins: [
                {
                  id: "added",
                  apiVersion: 1,
                  setup(api) {
                    events.push("setup");
                    api.commands.register<
                      Record<string, never>,
                      ResolvedChefConfig
                    >({
                      name: "inspect",
                      description: "inspect",
                      options: {},
                      load: async () => {
                        events.push("load");
                        return {
                          async run(context) {
                            events.push("run");
                            expect(context.config.backends[0]?.to).toBe(
                              "https://resolved.test/v1",
                            );
                            expect(
                              Object.isFrozen(context.config.backends),
                            ).toBe(true);
                          },
                        };
                      },
                    });
                  },
                },
              ],
            };
          },
        ],
      },
    );
    expect(result.code, result.messages).toBe(0);
    expect(events).toEqual([
      "transform",
      "setup",
      ...(args.length === 1 ? ["load", "run"] : []),
    ]);
    expect(received).toMatchObject({
      root: result.root,
      command: args[0],
      mode: "staging",
      target: "kubernetes",
    });
    expect(received?.configFile).toBe(join(result.root, "chef.config.ts"));
  }
});

test("global help and version bypass all transformers and setup", async () => {
  for (const args of [["--help"], ["--version"], ["help"]]) {
    const result = await runProject(args, {
      configTransformers: [
        () => {
          throw new Error("must not run");
        },
      ],
    });
    expect(result.code, result.messages).toBe(0);
  }
});

test("final config validation prevents setup and errors do not leak external values", async () => {
  let setupRan = false;
  const result = await runProject(["help", "--project", "--debug"], {
    app,
    preset: {},
    plugins: [
      {
        id: "never",
        apiVersion: 1,
        setup() {
          setupRan = true;
        },
      },
    ],
    configTransformers: [
      (config) => ({
        ...config,
        backends: [
          { from: "relative", to: "https://user:private-sentinel@example.com" },
        ],
      }),
    ],
  });
  expect(result.code).toBe(2);
  expect(setupRan).toBe(false);
  expect(result.messages).toContain("backends.0.from");
  expect(result.messages).not.toContain("private-sentinel");
});

test("CLI overrides replace invalid transformed dev settings", async () => {
  let port: number | undefined;
  const result = await runProject(["dev", "--port", "4200"], {
    app,
    preset: {},
    configTransformers: [(config) => ({ ...config, dev: { port: -1 } })],
    plugins: [
      {
        id: "chef:rsbuild",
        apiVersion: 1,
        setup(api) {
          api.commands.register<
            { port: { type: "number" } },
            ResolvedChefConfig
          >({
            name: "dev",
            description: "dev",
            options: { port: { type: "number" } },
            load: async () => ({
              async run(context) {
                port = context.config.dev.port;
              },
            }),
          });
        },
      },
    ],
  });
  expect(result.code, result.messages).toBe(0);
  expect(port).toBe(4200);
});

test("публичная ошибка трансформера видна без debug и не раскрывает cause", async () => {
  for (const flags of [[], ["--debug"]]) {
    const result = await runProject(["help", "--project", ...flags], {
      app,
      preset: {},
      configTransformers: [
        function loadParameters() {
          throw new ChefError(
            "GitLab не отдал _front/application.yml (HTTP 404) · ветка demo",
            2,
            {
              cause: new Error("private-sentinel"),
            },
          );
        },
      ],
    });
    expect(result.code).toBe(2);
    expect(result.messages).toContain("loadParameters");
    expect(result.messages).toContain(
      "_front/application.yml (HTTP 404) · ветка demo",
    );
    expect(result.messages).not.toContain("private-sentinel");
  }
});

test("transformer errors remain safe with debug enabled", async () => {
  const result = await runProject(["help", "--project", "--debug"], {
    app,
    preset: {},
    configTransformers: [
      function resolveEndpoints() {
        throw new Error("private-sentinel");
      },
    ],
  });
  expect(result.code).toBe(2);
  expect(result.messages).toContain("resolveEndpoints");
  expect(result.messages).not.toContain("private-sentinel");
});

test("plugin commands consume transformed global, frontend and backend attributes", async () => {
  const result = await runProject(["inspect"], {
    attributes: { team: "platform" },
    app: { ...app, attributes: { team: "catalog" } },
    preset: {},
    backends: [
      {
        from: "/api",
        to: "http://localhost:8080",
        attributes: { service: "catalog-api" },
      },
    ],
    federation: {
      remotes: [
        {
          name: "@test/widgets",
          entry: "/widgets/mf-manifest.json",
          attributes: { service: "widgets" },
        },
      ],
    },
    configTransformers: [
      (config) => ({
        ...config,
        attributes: { ...config.attributes, channel: "beta" },
        app: {
          ...config.app,
          attributes: { ...config.app?.attributes, region: "eu" },
        },
      }),
    ],
    plugins: [
      {
        id: "attributes",
        apiVersion: 1,
        setup(api) {
          api.commands.register<Record<string, never>, ResolvedChefConfig>({
            name: "inspect",
            description: "Проверить атрибуты",
            options: {},
            load: async () => ({
              async run(context) {
                const { app, backends, federation } = context.config;
                const remote =
                  federation === false ? undefined : federation.remotes?.[0];
                context.logger.info(
                  JSON.stringify({
                    global: context.config.attributes,
                    app: app.attributes,
                    backend: backends[0]?.attributes,
                    remote:
                      typeof remote === "object"
                        ? remote.attributes
                        : undefined,
                  }),
                );
              },
            }),
          });
        },
      },
    ],
  });
  expect(result.code, result.messages).toBe(0);
  expect(JSON.parse(result.messages)).toEqual({
    global: { team: "platform", channel: "beta" },
    app: { team: "catalog", region: "eu" },
    backend: { service: "catalog-api" },
    remote: { service: "widgets" },
  });
});
