import { ChefError } from "@micro-chef/core";
import type { NativeValidator } from "@micro-chef/plugin-rsbuild";
import { assertRuntimeNotShared } from "./shared";

// Federation 2.9.4 exposes the final shared settings only through its native plugin.
function sharedOptions(plugin: object): object {
  const options = "_options" in plugin ? plugin._options : undefined;
  if (
    options &&
    typeof options === "object" &&
    "shared" in options &&
    options.shared &&
    typeof options.shared === "object"
  ) {
    return options.shared;
  }
  throw new ChefError(
    "Несовместимая версия Module Federation или изменённый нативный плагин. Не удалось проверить итоговые настройки federation.shared",
  );
}

export function createFederationValidator(
  applicationName: string,
  pluginName: string,
): NativeValidator {
  return (configs) => {
    for (const { plugins, output } of configs) {
      const matches = plugins?.filter(
        (plugin) =>
          plugin &&
          typeof plugin === "object" &&
          "name" in plugin &&
          plugin.name === pluginName,
      );
      const plugin = matches?.[0];
      if (
        !plugin ||
        matches.length !== 1 ||
        output?.uniqueName !== applicationName
      ) {
        throw new ChefError(
          "Нативный плагин удалил, продублировал или переименовал управляемую федерацию",
        );
      }
      assertRuntimeNotShared(sharedOptions(plugin));
    }
  };
}
