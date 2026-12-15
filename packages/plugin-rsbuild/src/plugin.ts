import {
  definePlugin,
  typeGenerationPoint,
  type OptionDefinitions,
} from "@micro-chef/core";
import type { BuildConfig } from "./config";

export const rsbuildPluginId = "chef:rsbuild";

export function createRsbuildPlugin() {
  return definePlugin({
    id: rsbuildPluginId,
    apiVersion: 1,

    setup(api) {
      api.extensions.contribute(
        typeGenerationPoint<BuildConfig>("css"),
        async (_, context) => {
          const { generateCssTypes } = await import("./css-types");
          await generateCssTypes(context);
        },
      );

      const server = {
        port: { type: "number", description: "Фиксированный порт сервера" },
        host: { type: "string", description: "Адрес сервера" },
      } as const;
      const output = {
        "out-dir": {
          type: "string",
          description: "Каталог результатов сборки",
        },
      } as const;
      const commands = [
        {
          name: "build",
          description: "Собрать проект для production",
          options: {
            ...output,
            rsdoctor: {
              type: "boolean" as const,
              description: "Создать HTML-отчёт Rsdoctor об анализе сборки",
            },
            "proxy-remotes": {
              type: "boolean" as const,
              description: "Добавить в сборку прокси микрофронтов как в dev",
            },
          },
          load: () => import("./commands/build"),
        },
        {
          name: "dev",
          description: "Запустить сервер разработки",
          options: server,
          load: () => import("./commands/dev"),
        },
        {
          name: "preview",
          description: "Запустить предпросмотр готовой сборки",
          options: { ...server, ...output },
          load: () => import("./commands/preview"),
        },
      ];

      for (const definition of commands) {
        api.commands.register<OptionDefinitions, BuildConfig>({
          ...definition,
          load: async () => {
            const command = await definition.load();

            return {
              run: async (context, options) =>
                command.run({
                  ...context,
                  extensions: api.extensions,
                  overrides: options,
                }),
            };
          },
        });
      }
    },
  });
}
