import { definePlugin, type ChefPlugin } from "@micro-chef/core";
import { serverProviderPoint, type ServerProvider } from "@micro-chef/server";

export function createElysiaPlugin(): ChefPlugin {
  const provider: ServerProvider = {
    id: "chef:elysia",

    async build({ root, configFile, outputDirectory, settings }) {
      const { buildProduction } = await import("./build");

      await buildProduction(root, outputDirectory, settings, configFile);
    },

    async startDev({
      root,
      server,
      context,
      bridge,
      websocketPath,
      backends,
      csp,
      runtimeConfig,
      base,
      resourceProxies,
    }) {
      const { loadServerConfig } = await import("./config-loader");
      const configuration = await loadServerConfig(root);
      const { startDevelopment } = await import("./dev");
      const running = await startDevelopment(
        server,
        context,
        bridge,
        websocketPath,
        backends,
        configuration,
        csp,
        runtimeConfig,
        base,
        resourceProxies,
      );

      return {
        close: running.close,

        onError(listener) {
          running.httpServer.on("error", listener);

          return () => {
            running.httpServer.off("error", listener);
          };
        },
      };
    },

    async preview(input) {
      const { startPreview } = await import("./preview");

      return startPreview(input);
    },
  };

  return definePlugin({
    id: "chef:elysia",
    apiVersion: 1,

    setup(api) {
      api.extensions.contribute(serverProviderPoint, (providers) => [
        ...providers,
        provider,
      ]);
    },
  });
}
