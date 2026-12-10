import { ChefError } from "@micro-chef/core";
import type { FederationOptions } from "./config";

export function resolveRuntimePlugins(
  root: string,
  plugins: NonNullable<FederationOptions["runtimePlugins"]> = [],
): NonNullable<FederationOptions["runtimePlugins"]> {
  return plugins.map((plugin, index) => {
    const reference = typeof plugin === "string" ? plugin : plugin[0];
    let filename: string;

    try {
      filename = Bun.resolveSync(reference, root);
    } catch (cause) {
      throw new ChefError(
        `federation.runtimePlugins.${index}: не удалось найти модуль runtime-плагина`,
        2,
        { cause },
      );
    }

    return typeof plugin === "string" ? filename : [filename, plugin[1]];
  });
}
