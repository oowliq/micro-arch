import { definePlugin } from "@micro-chef/core";
import { rsbuildPluginId } from "@micro-chef/plugin-rsbuild";
import type { StorybookConfig } from "./settings";

export interface StorybookOptions {
  port?: number;
  federation?: boolean;
}

export function createStorybookPlugin(options: StorybookOptions = {}) {
  return definePlugin({
    id: "chef:storybook",
    apiVersion: 1,
    requires: [rsbuildPluginId],
    setup(api) {
      const port = {
        type: "number",
        description: "Порт Storybook на localhost",
        default: options.port ?? 6006,
      } as const;
      api.commands.register<{ port: typeof port }, StorybookConfig>({
        name: "storybook",
        description: "Запустить Storybook через сервер разработки",
        options: { port },
        async load() {
          const { start } = await import("./command");
          return {
            run: (ctx, { port }) => start(ctx, api.extensions, port, options),
          };
        },
      });
      api.commands.register<Record<string, never>, StorybookConfig>({
        name: "storybook-build",
        description: "Собрать статический Storybook",
        options: {},
        async load() {
          const { build } = await import("./command");
          return { run: (ctx) => build(ctx, api.extensions, options) };
        },
      });
    },
  });
}
