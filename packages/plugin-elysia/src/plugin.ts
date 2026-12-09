import { definePlugin, type ChefPlugin } from "@micro-chef/core";
import { serverProviderPoint, type ServerProvider } from "@micro-chef/server";
import { serverOutputDirectory } from "./artifact";

export function createElysiaPlugin(): ChefPlugin {
  const provider: ServerProvider = {
    id: "chef:elysia",
    reservedOutputPaths: [serverOutputDirectory],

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
      base,
      resourceProxies,
      application,
    }) {
      const { loadServerModules } = await import("./server-module");
      const configuration = await loadServerModules(root, server.modules);
      const { startDevelopment } = await import("./dev");
      const running = await startDevelopment(
        server,
        context,
        bridge,
        websocketPath,
        backends,
        configuration,
        csp,
        base,
        resourceProxies,
        application,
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
