import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { definePlugin, traceSkip } from "@micro-chef/core";
import {
  rsbuildConfigPoint,
  componentModulesPoint,
  type RsbuildConfig,
  rsbuildPluginId,
} from "@micro-chef/plugin-rsbuild";

const configNames = [
  "tailwind.config.js",
  "tailwind.config.cjs",
  "tailwind.config.mjs",
  "tailwind.config.ts",
  "tailwind.config.cts",
  "tailwind.config.mts",
];

export function createTailwindPlugin() {
  return definePlugin({
    id: "chef:tailwind",
    apiVersion: 1,
    requires: [rsbuildPluginId],

    setup(api) {
      api.extensions.contribute(rsbuildConfigPoint, async (config, context) => {
        if (context.command !== "build" && context.command !== "dev") {
          traceSkip(context.logger, "chef:tailwind", "только для build и dev");
          return config;
        }

        const configured = await configureComponents(config, context.root);
        if (configured === config) {
          traceSkip(
            context.logger,
            "chef:tailwind",
            "не найден tailwind.config.*",
          );
        } else if (context.logger.debugEnabled) {
          context.logger.debug?.("chef:tailwind · добавлен обработчик PostCSS");
        }
        return configured;
      });
      api.extensions.contribute(componentModulesPoint, (modules) => [
        ...modules,
        import.meta.url,
      ]);
    },
  });
}

export async function configureComponents(
  config: RsbuildConfig,
  root: string,
): Promise<RsbuildConfig> {
  const files = await readdir(root, { withFileTypes: true });
  const configName = configNames.find((name) =>
    files.some(
      (file) => file.name === name && (file.isFile() || file.isSymbolicLink()),
    ),
  );

  if (!configName) {
    return config;
  }

  const [{ default: tailwindcss }, { default: postcss }] = await Promise.all([
    import("tailwindcss"),
    import("postcss"),
  ]);
  const existingPostcss = config.tools?.postcss ?? [];

  return {
    ...config,
    tools: {
      ...config.tools,
      postcss: [
        ...(Array.isArray(existingPostcss)
          ? existingPostcss
          : [existingPostcss]),
        (options, { addPlugins }) => {
          options.implementation = postcss;
          addPlugins(tailwindcss({ config: join(root, configName) }));
        },
      ],
    },
  };
}
