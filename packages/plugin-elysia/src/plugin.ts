import { ArchError, definePlugin, type ArchPlugin } from "@micro-arch/core";
import {
  serverProviderPoint,
  type ServerProvider,
  type ServerConfiguration,
} from "@micro-arch/server";
import type { ServerConfiguration as ElysiaConfiguration } from "./types";

function isElysiaConfiguration(
  server: ServerConfiguration,
): server is ElysiaConfiguration {
  return (
    server.configure === undefined || typeof server.configure === "function"
  );
}

export function createElysiaPlugin(): ArchPlugin {
  const provider: ServerProvider = {
    id: "arch:elysia",

    async build({ configFile, outputDirectory, settings }) {
      const { buildProduction } = await import("./build");

      await buildProduction(configFile, outputDirectory, settings);
    },

    async startDev({ server, context, bridge, websocketPath, backends }) {
      if (!isElysiaConfiguration(server)) {
        throw new ArchError(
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
    id: "arch:elysia",
    apiVersion: 1,

    setup(api) {
      api.extensions.contribute(serverProviderPoint, (providers) => [
        ...providers,
        provider,
      ]);
    },
  });
}
