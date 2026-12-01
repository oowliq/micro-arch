import { ArchError, definePlugin } from "@micro-arch/core";
import {
  rsbuildConfigPoint,
  type BuildConfig,
} from "@micro-arch/plugin-rsbuild";
import { federationContainerName, resolveFederationRemotes } from "./remotes";
import type { FederationOptions } from "./config";

export function createFederationPlugin(options: FederationOptions) {
  return definePlugin({
    id: "arch:federation",
    apiVersion: 1,
    requires: ["arch:rsbuild"],

    setup(api) {
      api.commands.register<Record<string, never>, BuildConfig>({
        name: "types",
        options: {},
        description:
          "Сгенерировать и получить типы микрофронтов без сборки приложения",
        load: async () => {
          const { generateFederationTypes } = await import("./types");

          return {
            run: (context) => generateFederationTypes(options, context),
          };
        },
      });

      api.extensions.contribute(rsbuildConfigPoint, async (config, ctx) => {
        const { automaticTypesDisabled, consumeRemoteTypes } =
          await import("./types");
        const typesDisabled = automaticTypesDisabled();
        const applicationName = `@${ctx.config.app.scope}/${ctx.config.app.name}`;
        const { pluginModuleFederation } =
          await import("@module-federation/rsbuild-plugin");
        const plugin = pluginModuleFederation({
          name: federationContainerName(applicationName),
          exposes: { ...options.exposes },
          remotes: resolveFederationRemotes(options.remotes),
          shared: structuredClone(options.shared ?? {}),
          manifest: true,
          dts: typesDisabled
            ? false
            : {
                generateTypes: {
                  compileInChildProcess: false,
                  abortOnError: true,
                },
                consumeTypes: false,
              },
          // Arch owns type downloads; the separate MF websocket broker is unnecessary.
          dev: false,
        });

        ctx.protectPlugin(plugin, (configs) => {
          for (const native of configs) {
            const federation =
              native.plugins?.filter(
                (nativePlugin) =>
                  nativePlugin &&
                  typeof nativePlugin === "object" &&
                  "name" in nativePlugin &&
                  nativePlugin.name === "RspackModuleFederationPlugin",
              ) ?? [];

            if (
              federation.length !== 1 ||
              native.output?.uniqueName !== applicationName
            ) {
              throw new ArchError(
                "Нативный плагин удалил, продублировал или переименовал управляемую федерацию",
              );
            }
          }
        });

        const typeConsumer: typeof plugin = {
          name: "arch:federation-types",
          setup(api) {
            if (typesDisabled) {
              return;
            }

            api.onBeforeCreateCompiler(async () => {
              try {
                await consumeRemoteTypes(options, {
                  ...ctx,
                  logger: api.logger,
                });
              } catch (error) {
                ctx.signal.throwIfAborted();
                api.logger.warn(
                  error instanceof ArchError
                    ? error.message
                    : "Не удалось получить типы микрофронтов",
                );
              }
            });
          },
        };

        return {
          ...config,
          plugins: [...(config.plugins ?? []), plugin, typeConsumer],
        };
      });
    },
  });
}
