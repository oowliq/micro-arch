import { fileURLToPath } from "node:url";
import { ChefError, definePlugin } from "@micro-chef/core";
import {
  rsbuildConfigPoint,
  type BuildConfig,
} from "@micro-chef/plugin-rsbuild";
import {
  federationContainerName,
  resolveFederationRemotes,
  resolveProxiedRemotes,
} from "./remotes";
import type { FederationOptions } from "./config";

export function createFederationPlugin(
  configuration:
    FederationOptions | ((config: BuildConfig) => FederationOptions),
) {
  const resolveOptions = (config: BuildConfig) =>
    typeof configuration === "function" ? configuration(config) : configuration;

  return definePlugin({
    id: "chef:federation",
    apiVersion: 1,
    requires: ["chef:rsbuild"],

    setup(api) {
      api.commands.register<Record<string, never>, BuildConfig>({
        name: "types",
        options: {},
        description:
          "Сгенерировать и получить типы микрофронтов без сборки приложения",
        load: async () => {
          const { generateFederationTypes } = await import("./types");

          return {
            run: (context) =>
              generateFederationTypes(resolveOptions(context.config), context),
          };
        },
      });

      api.extensions.contribute(rsbuildConfigPoint, async (config, ctx) => {
        const options = resolveOptions(ctx.config);
        const { automaticTypesDisabled, consumeRemoteTypes } =
          await import("./types");
        const typesDisabled = automaticTypesDisabled();
        const proxiedRemotes =
          ctx.command === "dev" || ctx.proxyRemotes
            ? resolveProxiedRemotes(options)
            : undefined;

        if (ctx.proxyRemotes) {
          for (const { name, prefix, upstream } of proxiedRemotes ?? []) {
            ctx.addResourceProxy({ name, prefix, upstream });
          }
        }

        if (
          ctx.command === "dev" &&
          Object.keys(options.exposes ?? {}).length
        ) {
          // Lazy compilation triggers use the page origin, which belongs to the host.
          config.dev = { ...config.dev, lazyCompilation: false };
        }

        const applicationName = `@${ctx.config.app.scope}/${ctx.config.app.name}`;
        const { pluginModuleFederation, PLUGIN_NAME } =
          await import("@module-federation/rsbuild-plugin");
        const plugin = pluginModuleFederation({
          name: federationContainerName(applicationName),
          exposes: { ...options.exposes },
          remotes: resolveFederationRemotes(proxiedRemotes ?? options.remotes),
          shared: structuredClone(options.shared ?? {}),
          manifest: true,
          runtimePlugins: [
            fileURLToPath(new URL("./runtime.js", import.meta.url)),
          ],
          dts: typesDisabled
            ? false
            : {
                generateTypes: {
                  compileInChildProcess: false,
                  abortOnError: true,
                },
                consumeTypes: false,
              },
          // Chef owns type downloads; the separate MF websocket broker is unnecessary.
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
                  nativePlugin.name === PLUGIN_NAME,
              ) ?? [];

            if (
              federation.length !== 1 ||
              native.output?.uniqueName !== applicationName
            ) {
              throw new ChefError(
                "Нативный плагин удалил, продублировал или переименовал управляемую федерацию",
              );
            }
          }
        });

        const typeConsumer: typeof plugin = {
          name: "chef:federation-types",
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
                  error instanceof ChefError
                    ? error.message
                    : "Не удалось получить типы микрофронтов",
                );
              }
            });
          },
        };

        const plugins = [...(config.plugins ?? []), plugin, typeConsumer];

        if (ctx.command === "dev" && proxiedRemotes?.length) {
          const { createFederationProxy } = await import("./dev-proxy");
          const proxyPlugin: typeof plugin = {
            name: "chef:federation-dev-proxy",
            setup(api) {
              // Compose after rsbuild.configure so user setup cannot replace the proxy.
              api.modifyRsbuildConfig({
                order: "post",
                handler(config) {
                  const previousSetup = config.server?.setup ?? [];
                  const setup = Array.isArray(previousSetup)
                    ? previousSetup
                    : [previousSetup];

                  config.server = {
                    ...config.server,
                    setup: [
                      ({ server }) => {
                        server.middlewares.use(
                          createFederationProxy(proxiedRemotes, ctx.logger),
                        );
                      },
                      ...setup,
                    ],
                  };
                },
              });
            },
          };

          ctx.protectPlugin(proxyPlugin);
          plugins.push(proxyPlugin);
        }

        return {
          ...config,
          plugins,
        };
      });
    },
  });
}
