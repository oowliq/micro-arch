import { resolve } from "node:path";
import { ChefError } from "@micro-chef/core";
import { getConfig } from "@tanstack/router-plugin";
import { tanstackRouter } from "@tanstack/router-plugin/rspack";
import type { TanStackRouterOptions } from "./plugin";

export function createRouterPlugin(
  root: string,
  options: TanStackRouterOptions,
) {
  let config: ReturnType<typeof getConfig>;

  try {
    config = getConfig({ ...options, target: "react" }, root);
  } catch {
    throw new ChefError(
      "TanStack Router: некорректные настройки плагина или tsr.config.json",
    );
  }

  config.autoCodeSplitting ??= true;

  if (typeof config.virtualRouteConfig === "string") {
    config.virtualRouteConfig = resolve(root, config.virtualRouteConfig);
  }

  // The Rspack adapter uses cwd; the loader above resolves project paths from root.
  return tanstackRouter(() => config);
}
