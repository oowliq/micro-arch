import type { RsbuildPlugin, Rspack } from "@rsbuild/core";
import { ChefError } from "@micro-chef/core";
import {
  readRuntimeConfig,
  findRuntimeConfigSlot,
  runtimeConfigPlaceholder,
  serializeRuntimeConfig,
  type RuntimeConfigBindings,
} from "@micro-chef/server";

export function createRuntimeConfigPlugin(
  variables: RuntimeConfigBindings,
  development: boolean,
  assets: Set<string>,
): RsbuildPlugin {
  const serialized = development
    ? serializeRuntimeConfig(readRuntimeConfig(variables))
    : runtimeConfigPlaceholder;

  return {
    name: "chef:runtime-config",
    setup(api) {
      api.modifyRspackConfig((config, { rspack, environment }) => {
        const sri = environment.config.security.sri.enable;
        const integrityEnabled =
          sri === true || (sri === "auto" && config.mode === "production");
        if (!development && integrityEnabled) {
          throw new ChefError(
            "runtimeConfig несовместим с build-time SRI: содержимое JS меняется при запуске сервера",
          );
        }

        class ConfigRuntimeModule extends rspack.RuntimeModule {
          constructor() {
            super("chef runtime config");
          }

          generate() {
            return `${rspack.RuntimeGlobals.require}.chefRuntimeConfig = Object.freeze(JSON.parse(${serialized}));`;
          }
        }

        config.plugins ??= [];
        config.plugins.push({
          apply(compiler: Rspack.Compiler) {
            compiler.hooks.thisCompilation.tap(
              "chef:runtime-config",
              (compilation) => {
                compilation.hooks.additionalTreeRuntimeRequirements.tap(
                  "chef:runtime-config",
                  (chunk, requirements) => {
                    requirements.add(rspack.RuntimeGlobals.requireScope);
                    compilation.addRuntimeModule(
                      chunk,
                      new ConfigRuntimeModule(),
                    );
                  },
                );
                if (!development) {
                  compilation.hooks.processAssets.tap(
                    {
                      name: "chef:runtime-config",
                      stage: rspack.Compilation.PROCESS_ASSETS_STAGE_REPORT,
                    },
                    () =>
                      recordRuntimeAssets(
                        compilation,
                        assets,
                        Object.values(environment.htmlPaths),
                      ),
                  );
                }
              },
            );
          },
        });
      });
    },
  };
}

/** Only runtime chunks own a slot; public files and ordinary lazy chunks are untouched. */
function recordRuntimeAssets(
  compilation: Rspack.Compilation,
  assets: Set<string>,
  htmlPaths: readonly string[],
): void {
  for (const name of htmlPaths) {
    const html = compilation.getAsset(name)?.source.source().toString();
    if (html?.includes(runtimeConfigPlaceholder.slice(1, -1))) {
      throw new ChefError(
        "runtimeConfig несовместим с inlineScripts для runtime-чанка: оставьте этот JS отдельным ресурсом",
      );
    }
  }

  for (const chunk of compilation.chunks) {
    if (!chunk.hasRuntime()) {
      continue;
    }

    let found = false;
    for (const name of chunk.files) {
      const source = compilation.getAsset(name)?.source.source().toString();
      if (source && findRuntimeConfigSlot(source)) {
        assets.add(name);
        found = true;
      }
    }

    if (!found) {
      throw new ChefError(
        "В runtime-чанке отсутствует слот конфигурации: проверьте настройки вывода и минификатора",
      );
    }
  }
}
