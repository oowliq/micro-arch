import { fileURLToPath } from "node:url";
import { ChefError, definePlugin } from "@micro-chef/core";
import {
  rsbuildConfigPoint,
  type BuildConfig,
} from "@micro-chef/plugin-rsbuild";
import {
  resolveFederationContainers,
  resolveFederationRemote,
  resolveProxiedRemotes,
} from "./remotes";
import type { FederationOptions } from "./config";
import { assertRuntimeNotShared } from "./shared";
import { resolveRuntimePlugins } from "./runtime-plugins";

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
        assertRuntimeNotShared(options.shared);
        const { automaticTypesDisabled, consumeRemoteTypes } =
          await import("./types");
        const typesDisabled = automaticTypesDisabled();
        const proxiedRemotes =
          ctx.command === "dev" || ctx.proxyRemotes
            ? resolveProxiedRemotes(
                options,
                ctx.command === "dev" ? "dev" : "build",
              )
            : undefined;

        for (const remote of options.remotes ?? []) {
          ctx.addRemote(resolveFederationRemote(remote));
        }

        if (proxiedRemotes) {
          for (const { name, prefix, upstream, server } of proxiedRemotes) {
            ctx.addResourceProxy({ name, prefix, upstream, server });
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
        const containers = resolveFederationContainers(
          applicationName,
          proxiedRemotes ?? options.remotes,
        );
        const development =
          ctx.command === "dev" && config.mode === "development";
        const { pluginModuleFederation, PLUGIN_NAME } =
          await import("@module-federation/rsbuild-plugin");
        const plugin = pluginModuleFederation({
          ...containers,
          exposes: { ...options.exposes },
          shared: structuredClone(options.shared ?? {}),
          // Load local development dependencies before production remotes can provide them.
          shareStrategy: development ? "loaded-first" : "version-first",
          manifest: true,
          runtimePlugins: [
            fileURLToPath(new URL("./runtime.js", import.meta.url)),
            ...(development
              ? [fileURLToPath(new URL("./dev-runtime.js", import.meta.url))]
              : []),
            ...resolveRuntimePlugins(ctx.root, options.runtimePlugins),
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
            for (const nativePlugin of federation) {
              if (
                nativePlugin &&
                typeof nativePlugin === "object" &&
                "_options" in nativePlugin
              ) {
                const settings = nativePlugin._options;
                if (
                  settings &&
                  typeof settings === "object" &&
                  "shared" in settings
                ) {
                  assertRuntimeNotShared(settings.shared);
                }
              }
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

        return {
          ...config,
          plugins,
        };
      });
    },
  });
}
