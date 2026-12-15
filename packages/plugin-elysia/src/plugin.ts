import { definePlugin, type ChefPlugin } from "@micro-chef/core";
import { serverProviderPoint, type ServerProvider } from "@micro-chef/server";
import { serverOutputDirectory } from "./artifact";

export function createElysiaPlugin(): ChefPlugin {
  const provider: ServerProvider = {
    id: "chef:elysia",
    reservedOutputPaths: [serverOutputDirectory],

    async resolveBuildInputs(root, server) {
      const { findServerModules } = await import("./server-module");
      return findServerModules(root, server.modules);
    },

    async build({ root, outputDirectory, settings, configFile, ...files }) {
      const { buildProduction } = await import("./build");

      await buildProduction(root, outputDirectory, settings, configFile, files);
    },

    async startDev(input) {
      const { loadServerModules } = await import("./server-module");
      const configuration = await loadServerModules(
        input.root,
        input.server.modules,
      );
      const { startDevelopmentServer } = await import("./dev");
      const running = await startDevelopmentServer(input, configuration);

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

    async startDevUpstream(input) {
      const { loadServerModules } = await import("./server-module");
      const configuration = await loadServerModules(
        input.root,
        input.server.modules,
      );
      const { startDevelopmentUpstream } = await import("./dev");
      return startDevelopmentUpstream(input, configuration);
    },

    async preview(input) {
      const { startPreview } = await import("./preview");

      return startPreview(input);
    },
  };

  return definePlugin({
    id: provider.id,
    apiVersion: 1,

    setup(api) {
      api.extensions.contribute(serverProviderPoint, (providers) => [
        ...providers,
        provider,
      ]);
    },
  });
}
