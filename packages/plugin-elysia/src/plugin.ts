import { ChefError, definePlugin, type ChefPlugin } from "@micro-chef/core";
import {
  serverProviderPoint,
  type ServerProvider,
  type ServerConfiguration,
} from "@micro-chef/server";
import type { ServerConfiguration as ElysiaConfiguration } from "./types";

function isElysiaConfiguration(
  server: ServerConfiguration,
): server is ElysiaConfiguration {
  return (
    server.configure === undefined || typeof server.configure === "function"
  );
}

export function createElysiaPlugin(): ChefPlugin {
  const provider: ServerProvider = {
    id: "chef:elysia",

    async build({ configFile, outputDirectory, settings }) {
      const { buildProduction } = await import("./build");

      await buildProduction(configFile, outputDirectory, settings);
    },

    async startDev({ server, context, bridge, websocketPath, backends }) {
      if (!isElysiaConfiguration(server)) {
        throw new ChefError(
          "server.configure: ожидалась функция настройки Elysia",
        );
      }

      const { startDevelopment } = await import("./dev");
      const running = await startDevelopment(
        server,
        context,
        bridge,
        websocketPath,
        backends,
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
