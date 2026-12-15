import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ChefError, definePlugin, traceSkip } from "@micro-chef/core";
import {
  rsbuildConfigPoint,
  rsbuildPluginId,
} from "@micro-chef/plugin-rsbuild";
import type { Config } from "@tanstack/router-plugin";
import { z } from "zod";

export type TanStackRouterOptions = Omit<Partial<Config>, "target">;

const dependencyMap = z.record(z.string(), z.string()).optional();
const packageSchema = z.object({
  dependencies: dependencyMap,
  devDependencies: dependencyMap,
  optionalDependencies: dependencyMap,
  peerDependencies: dependencyMap,
});

async function hasReactRouter(root: string): Promise<boolean> {
  let source: string;

  try {
    source = await readFile(join(root, "package.json"), "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return false;
    }

    throw new ChefError(
      "TanStack Router: не удалось прочитать package.json проекта",
    );
  }

  let manifest: z.infer<typeof packageSchema>;

  try {
    manifest = packageSchema.parse(JSON.parse(source));
  } catch {
    throw new ChefError(
      "TanStack Router: некорректные зависимости package.json проекта",
    );
  }

  return Object.values(manifest).some((dependencies) =>
    Object.hasOwn(dependencies ?? {}, "@tanstack/react-router"),
  );
}

export function createTanStackRouterPlugin(
  options: TanStackRouterOptions = {},
) {
  return definePlugin({
    id: "chef:tanstack-router",
    apiVersion: 1,
    requires: [rsbuildPluginId],

    setup(api) {
      api.extensions.contribute(rsbuildConfigPoint, async (config, context) => {
        if (context.command !== "build" && context.command !== "dev") {
          traceSkip(
            context.logger,
            "chef:tanstack-router",
            "только для build и dev",
          );
          return config;
        }

        if (!(await hasReactRouter(context.root))) {
          traceSkip(
            context.logger,
            "chef:tanstack-router",
            "нет прямой зависимости @tanstack/react-router",
          );
          return config;
        }

        const { createRouterPlugin } = await import("./router");
        const routerPlugin = createRouterPlugin(context.root, options);
        if (context.logger.debugEnabled) {
          context.logger.debug?.(
            "chef:tanstack-router · подключение плагина Rspack",
          );
        }
        const existingRspack = config.tools?.rspack ?? [];

        return {
          ...config,
          tools: {
            ...config.tools,
            rspack: [
              ...(Array.isArray(existingRspack)
                ? existingRspack
                : [existingRspack]),
              (_config, { appendPlugins }) => {
                appendPlugins(routerPlugin);
              },
            ],
          },
        };
      });
    },
  });
}
