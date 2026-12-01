import { definePlugin } from '@micro-arch/core';
import { rsbuildConfigPoint } from '@micro-arch/rsbuild';
import type { FederationOptions } from './config.js';
export function createFederationPlugin(options: FederationOptions) {
  return definePlugin({
    id: 'arch:federation',
    apiVersion: 1,
    requires: ['arch:rsbuild'],
    setup(api) {
      api.extensions.contribute(rsbuildConfigPoint, async (config, ctx) => {
        const { pluginModuleFederation } = await import('@module-federation/rsbuild-plugin');
        const plugin = pluginModuleFederation({
          name: ctx.config.app.name,
          exposes: { ...options.exposes },
          remotes: { ...options.remotes },
          shared: structuredClone(options.shared ?? {}),
          manifest: true,
          dts: false,
        });
        return { ...config, plugins: [...(config.plugins ?? []), plugin] };
      });
    },
  });
}
