import { prefixDeploymentPath } from "@micro-chef/runtime/internal";
import { readAppPrefix, readDeploymentPrefix } from "./deployment";
import { createChefLogger, ChefError } from "@micro-chef/core";
import { createBackendHandler } from "./backends";
import { createBackendWebSocketProxy } from "./backend-websocket";
import { createRemoteServerProxy } from "./remote-server-proxy";
import {
  createResourceProxyHandler,
  formatCommandSummary,
  formatDestination,
  type ProductionOverrides,
} from "@micro-chef/server";
import { createApplication } from "./application";
import { createServerLifecycle } from "./lifecycle";
import { createAssetHandler } from "./static";
import { validateServerConfig } from "./config-loader";
import type { ProductionMetadata, ServerConfig } from "./types";

export type { ProductionOverrides } from "@micro-chef/server";

export async function startProduction(
  configuration: ServerConfig,
  metadata: ProductionMetadata,
  directory: string,
  overrides: ProductionOverrides = {},
) {
  const logger = overrides.logger ?? createChefLogger({ scope: "Elysia" });
  const command = overrides.command ?? "start";

  validateServerConfig(configuration);
  const deploymentPrefix = readDeploymentPrefix();
  const appPrefix = readAppPrefix();

  const host = overrides.host ?? metadata.host;
  const port = overrides.port ?? metadata.port;

  if (!Number.isInteger(port) || port < 1 || port > 65535 || !host.trim()) {
    throw new ChefError("Некорректный host/port сервера");
  }

  const websockets = createBackendWebSocketProxy(logger);
  const remoteServers = createRemoteServerProxy(
    metadata.resourceProxies,
    logger,
    websockets.upgrade,
  );
  const proxy = createBackendHandler(
    metadata.backends,
    logger,
    websockets.upgrade,
  );
  const resources = createResourceProxyHandler(
    metadata.resourceProxies,
    logger,
  );
  const app = await createApplication(
    configuration,
    {
      command,
      mode: metadata.mode,
      logger,
      options: metadata.options ?? {},
    },
    metadata.csp,
    metadata.base,
  );
  const lifecycle = createServerLifecycle(app, metadata.csp);
  const assets = await createAssetHandler(
    directory,
    metadata,
    deploymentPrefix,
    appPrefix,
  );

  app.all(
    "*",
    async ({ request, server }) => {
      const remote = await remoteServers(request, server);
      if (remote !== undefined) {
        return remote ?? undefined;
      }
      const resource = await resources(request);
      if (resource) {
        return resource;
      }

      const proxied = await proxy(request, server);
      return proxied !== undefined ? (proxied ?? undefined) : assets(request);
    },
    {
      parse: "none",
    },
  );

  try {
    app.listen({
      hostname: host,
      port,
      reusePort: false,
      websocket: lifecycle.websocket,
    });
    lifecycle.markStarted();
  } catch (cause) {
    websockets.close();
    await lifecycle.close(true);

    throw new ChefError(`Не удалось запустить Elysia на ${host}:${port}`, 1, {
      cause,
    });
  }

  if (!metadata.silent) {
    const details: [string, string][] = [
      [
        "Адрес сервера",
        formatDestination(
          `http://${host.includes(":") ? `[${host}]` : host}:${port}${metadata.base}`,
        ),
      ],
      ["Каталог сборки", directory],
    ];
    if (deploymentPrefix || appPrefix) {
      details.push([
        "Внешний путь (ingress)",
        `${deploymentPrefix}${appPrefix}${metadata.base}`,
      ]);
    }
    const remotes = metadata.remotes?.map((remote) => ({
      ...remote,
      entry:
        remote.entry.startsWith("/") && !remote.entry.startsWith("//")
          ? prefixDeploymentPath(deploymentPrefix, remote.entry)
          : remote.entry,
    }));
    logger.info(
      formatCommandSummary({ ...metadata, remotes, command, details }),
    );
  }

  return {
    close() {
      const closing = lifecycle.close();
      websockets.close();
      return closing;
    },
  };
}

/** Used only by the generated standalone executable; embedded preview owns its signals. */
export async function runStandalone(
  start: () => Promise<{ close(): Promise<void> }>,
) {
  const logger = createChefLogger({ scope: "Elysia" });

  try {
    const server = await start();
    let closing = false;
    const close = async (code: number) => {
      if (closing) {
        process.exit(code);
      }

      closing = true;
      // Keep this unrefed deadline after cleanup: detached request code can retain handles.
      const timeout = setTimeout(() => process.exit(code), 7000);

      timeout.unref();

      try {
        await server.close();
        process.exitCode = code;
      } catch {
        logger.error("Ошибка остановки Elysia");
        process.exitCode = 1;
      } finally {
        process.off("SIGINT", interrupt);
        process.off("SIGTERM", terminate);
      }
    };
    const interrupt = () => {
      void close(130);
    };
    const terminate = () => {
      void close(143);
    };

    process.on("SIGINT", interrupt);
    process.on("SIGTERM", terminate);
  } catch (cause) {
    logger.error(
      cause instanceof ChefError
        ? cause.message
        : "Не удалось запустить production-сервер",
    );
    process.exitCode = 1;
  }
}
