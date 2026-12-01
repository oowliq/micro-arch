import { ArchError, definePlugin } from "@micro-arch/core";
import { rsbuildConfigPoint } from "@micro-arch/plugin-rsbuild";
import {
  federationContainerName,
  resolveFederationRemotes,
} from "./remotes.js";
import type { FederationOptions } from "./config.js";
export function createFederationPlugin(options: FederationOptions) {
  return definePlugin({
    id: "arch:federation",
    apiVersion: 1,
    requires: ["arch:rsbuild"],
    setup(api) {
      api.extensions.contribute(rsbuildConfigPoint, async (config, ctx) => {
        const { pluginModuleFederation } =
          await import("@module-federation/rsbuild-plugin");
        const plugin = pluginModuleFederation({
          name: federationContainerName(
            `@${ctx.config.app.scope}/${ctx.config.app.name}`,
          ),
          exposes: { ...options.exposes },
          remotes: resolveFederationRemotes(options.remotes),
          shared: structuredClone(options.shared ?? {}),
          manifest: true,
          dts: false,
        });
        ctx.protectPlugin(plugin, (configs) => {
          for (const native of configs) {
            const federation =
              native.plugins?.filter(
                (p) =>
                  p &&
                  typeof p === "object" &&
                  "name" in p &&
                  p.name === "RspackModuleFederationPlugin",
              ) ?? [];
            if (
              federation.length !== 1 ||
              native.output?.uniqueName !==
                `@${ctx.config.app.scope}/${ctx.config.app.name}`
            ) {
              throw new ArchError(
                "Нативный плагин удалил, продублировал или переименовал управляемую федерацию",
              );
            }
          }
        });
        return { ...config, plugins: [...(config.plugins ?? []), plugin] };
      });
    },
  });
}
