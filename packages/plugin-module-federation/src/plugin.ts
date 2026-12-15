import { fileURLToPath } from "node:url";
import {
  ChefError,
  definePlugin,
  traceSkip,
  typeGenerationPoint,
} from "@micro-chef/core";
import {
  rsbuildConfigPoint,
  rsbuildPluginId,
  type BuildConfig,
} from "@micro-chef/plugin-rsbuild";
import {
  resolveFederationContainers,
  resolveFederationRemote,
  resolveProxiedRemotes,
} from "./remotes";
import type { ResourceProxy } from "@micro-chef/server";
import type { FederationOptions } from "./config";
import { assertRuntimeNotShared } from "./shared";
import { resolveRuntimePlugins } from "./runtime-plugins";
import { createFederationValidator } from "./native-federation";

export const federationPluginId = "chef:federation";

export function createFederationPlugin(
  configuration:
    FederationOptions | ((config: BuildConfig) => FederationOptions),
) {
  const resolveOptions = (config: BuildConfig) =>
    typeof configuration === "function" ? configuration(config) : configuration;

  return definePlugin({
    id: federationPluginId,
    apiVersion: 1,
    requires: [rsbuildPluginId],

    setup(api) {
      api.extensions.contribute(
        typeGenerationPoint<BuildConfig>("mf"),
        async (_, context) => {
          const { generateFederationTypes } = await import("./types");
          await generateFederationTypes(
            resolveOptions(context.config),
            context,
          );
        },
      );

      api.extensions.contribute(rsbuildConfigPoint, async (config, ctx) => {
        const options = resolveOptions(ctx.config);
        const applicationName = `@${ctx.config.app.scope}/${ctx.config.app.name}`;
        const { host, resourceProxies } = resolveFederationHost({
          application: applicationName,
          options,
          root: ctx.root,
          dev: ctx.command === "dev",
          mode: config.mode,
          proxyRemotes: ctx.proxyRemotes,
        });
        const { automaticTypesDisabled, consumeRemoteTypes } =
          await import("./types");
        const typesDisabled = automaticTypesDisabled();
        if (typesDisabled) {
          traceSkip(
            ctx.logger,
            "chef:federation · автоматические типы",
            "задан CHEF_TYPES_DISABLED",
          );
        }
        if (ctx.logger.debugEnabled) {
          ctx.logger.debug?.(
            `chef:federation · стратегия ${host.shareStrategy} · прокси: ${resourceProxies.length}`,
          );
        }
        for (const remote of options.remotes ?? []) {
          ctx.addRemote(resolveFederationRemote(remote));
        }

        for (const proxy of resourceProxies) {
          ctx.addResourceProxy(proxy);
        }

        if (
          ctx.command === "dev" &&
          Object.keys(options.exposes ?? {}).length
        ) {
          // Lazy compilation triggers use the page origin, which belongs to the host.
          config.dev = { ...config.dev, lazyCompilation: false };
        }

        const { pluginModuleFederation, PLUGIN_NAME } =
          await import("@module-federation/rsbuild-plugin");
        const plugin = pluginModuleFederation({
          ...host,
          exposes: { ...options.exposes },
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
          // Chef owns type downloads; the separate MF websocket broker is unnecessary.
          dev: false,
        });

        ctx.protectPlugin(
          plugin,
          createFederationValidator(applicationName, PLUGIN_NAME),
        );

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

interface FederationHostInput {
  application: string;
  options: FederationOptions;
  root: string;
  dev: boolean;
  mode?: string;
  proxyRemotes?: boolean;
}

interface FederationHost extends Pick<
  FederationOptions,
  "shared" | "runtimePlugins"
> {
  name: string;
  remotes: Record<string, string>;
  shareStrategy: "loaded-first" | "version-first";
}

/** Resolve browser entries and server routes together. */
export function resolveFederationHost({
  application,
  options,
  root,
  dev,
  mode,
  proxyRemotes,
}: FederationHostInput): {
  host: FederationHost;
  resourceProxies: ResourceProxy[];
} {
  assertRuntimeNotShared(options.shared);
  const proxies =
    dev || proxyRemotes
      ? resolveProxiedRemotes(options, dev ? "dev" : "build")
      : undefined;
  const localSharing = dev && mode === "development";
  const host: FederationHost = {
    ...resolveFederationContainers(application, proxies ?? options.remotes),
    shared: structuredClone(options.shared ?? {}),
    shareStrategy: localSharing ? "loaded-first" : "version-first",
    runtimePlugins: [
      fileURLToPath(new URL("./runtime.js", import.meta.url)),
      ...(localSharing
        ? [fileURLToPath(new URL("./dev-runtime.js", import.meta.url))]
        : []),
      ...resolveRuntimePlugins(root, options.runtimePlugins),
    ],
  };
  const resourceProxies = (proxies ?? []).map(
    ({ name, prefix, upstream, server }) => ({
      name,
      prefix,
      upstream,
      server,
    }),
  );
  return { host, resourceProxies };
}
