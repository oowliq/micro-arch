import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChefPlugin } from "@micro-chef/core";
import { runCli } from "../src/application/run";
import { resolveChefConfig } from "../src/configuration/resolve";
import { prepareChefConfig } from "../src/configuration/transform";
import { resolveProjectPlugins } from "../src/preset";
import type { ResolvedChefConfig } from "../src/configuration/types";

async function runProject(args: string[], plugin: ChefPlugin) {
  const root = await mkdtemp(join(tmpdir(), "chef command policy "));
  const messages: string[] = [];

  try {
    await writeFile(join(root, "chef.config.ts"), "export default {};");
    const code = await runCli([...args, "--root", root], {
      version: "test",
      prepare: (_loaded, context) =>
        prepareChefConfig(
          {
            app: { scope: "test", name: "commands" },
            server: { host: "127.0.0.1", port: 4100 },
            preset: {},
            plugins: [plugin],
          },
          context,
        ),
      resolve: resolveChefConfig,
      plugins: resolveProjectPlugins,
      logger: {
        info: (message) => messages.push(message),
        warn: (message) => messages.push(message),
        error: (message) => messages.push(message),
      },
    });

    return { code, messages: messages.join("\n") };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("CLI reserves backend command names and aliases even without its default preset", async () => {
  for (const reserved of ["build", "dev", "preview", "create", "types"]) {
    for (const alias of [false, true]) {
      let handlerLoaded = false;
      const result = await runProject(["help", "--project"], {
        id: "custom",
        apiVersion: 1,
        setup(api) {
          api.commands.register({
            name: alias ? "inspect" : reserved,
            aliases: alias ? [reserved] : [],
            description: "inspect",
            options: {},
            load: async () => {
              handlerLoaded = true;
              return { run: async () => {} };
            },
          });
        },
      });

      expect(result.code, result.messages).toBe(2);
      expect(result.messages).toContain(
        `Зарезервированная команда ${reserved}`,
      );
      expect(handlerLoaded).toBe(false);
    }
  }
});

test("third-party port and host options remain separate from backend configuration", async () => {
  let received: unknown;
  const result = await runProject(
    ["inspect", "--port", "serial1", "--host", "9"],
    {
      id: "custom",
      apiVersion: 1,
      setup(api) {
        api.commands.register<
          {
            port: { type: "string" };
            host: { type: "number" };
          },
          ResolvedChefConfig
        >({
          name: "inspect",
          description: "inspect",
          options: { port: { type: "string" }, host: { type: "number" } },
          load: async () => ({
            async run(context, options) {
              received = {
                options,
                frozen: Object.isFrozen(options),
                host: context.config.server.host,
                port: context.config.server.port,
              };
            },
          }),
        });
      },
    },
  );

  expect(result.code, result.messages).toBe(0);
  expect(received).toEqual({
    options: { port: "serial1", host: 9 },
    frozen: true,
    host: "127.0.0.1",
    port: 4100,
  });
});
