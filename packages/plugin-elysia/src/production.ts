import { getBackendTargetResolver } from "./backend-target";
import { prefixDeploymentPath } from "@micro-chef/runtime/internal";
import { readAppPrefix, readDeploymentPrefix } from "./deployment";
import {
  captureConsole,
  createChefLogger,
  ChefError,
  type Logger,
} from "@micro-chef/core";
import { createBackendHandler } from "./backends";
import { createBackendWebSocketProxy } from "./backend-websocket";
import {
  createPreviewRemoteProxy,
  createRemoteServerProxy,
  resolvePreviewProxies,
} from "./remote-server-proxy";
import {
  createResourceProxyHandler,
  filterServerLogger,
  formatCommandSummary,
  formatDestination,
  type ProductionOverrides,
} from "@micro-chef/server";
import { createApplication } from "./application";
import { createServerLifecycle } from "./lifecycle";
import { createResponseHeaderPolicy } from "./response-headers";
import { collectExcludedAssets } from "./server-module";
import { createAssetHandler } from "./static";
import type { ProductionMetadata, ServerModule } from "./types";

export type { ProductionOverrides } from "@micro-chef/server";

const serverExitTimeoutMs = 7_000;

export async function startProduction(
  configuration:
    | ServerModule
    | ServerModule[]
    | (() => Promise<ServerModule | ServerModule[]>),
  metadata: ProductionMetadata,
  directory: string,
  overrides: ProductionOverrides = {},
) {
  const logger = filterServerLogger(
    overrides.logger ??
      createChefLogger({ scope: "Elysia", service: metadata.application }),
    metadata.logLevel ?? (metadata.silent ? "silent" : "info"),
  );
  const restoreConsole = captureConsole(logger);
  try {
    const resolved =
      typeof configuration === "function"
        ? await configuration()
        : configuration;
    const server = await startProductionServer(
      resolved,
      metadata,
      directory,
      overrides,
      logger,
    );
    return {
      async close() {
        try {
          await server.close();
        } finally {
          restoreConsole();
        }
      },
    };
  } catch (error) {
    restoreConsole();
    throw error;
  }
}

async function startProductionServer(
  configuration: ServerModule | ServerModule[],
  metadata: ProductionMetadata,
  directory: string,
  overrides: ProductionOverrides,
  logger: Logger,
) {
  const command = overrides.command ?? "start";

  const deploymentPrefix = readDeploymentPrefix();
  const appPrefix = readAppPrefix();

  const host = overrides.host ?? metadata.host;
  const port = overrides.port ?? metadata.port;

  if (!Number.isInteger(port) || port < 1 || port > 65535 || !host.trim()) {
    throw new ChefError("Некорректный host/port сервера");
  }

  const websockets = createBackendWebSocketProxy(logger);
  const responseHeaders = createResponseHeaderPolicy(
    metadata.responseHeaders,
    metadata.backends,
  );
  const resourceProxies =
    command === "preview"
      ? resolvePreviewProxies(metadata)
      : metadata.resourceProxies;
  const remoteServers = createRemoteServerProxy(
    resourceProxies,
    logger,
    websockets.upgrade,
  );

  const resources = createResourceProxyHandler(resourceProxies, logger);
  const modules = Array.isArray(configuration)
    ? configuration
    : [configuration];
  const app = await createApplication(
    modules,
    {
      command,
      target: metadata.target,
      mode: metadata.mode,
      logger,
      logLevel: metadata.logLevel,
      options: metadata.options ?? {},
    },
    metadata.csp,
    metadata.base,
    responseHeaders,
  );
  const lifecycle = createServerLifecycle(
    app,
    logger,
    metadata.csp,
    responseHeaders,
  );
  try {
    const proxy = createBackendHandler(
      metadata.backends,
      logger,
      websockets.upgrade,
      true,
      responseHeaders,
      getBackendTargetResolver(app),
    );
    const assets = await createAssetHandler(
      directory,
      metadata,
      deploymentPrefix,
      appPrefix,
      collectExcludedAssets(modules, command),
    );

    const previewRemotes =
      command === "preview"
        ? createPreviewRemoteProxy(
            { remotes: metadata.remotes, resourceProxies },
            logger,
            websockets.upgrade,
            (request) => assets(request, "file"),
          )
        : undefined;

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
        if (proxied !== undefined) {
          return proxied ?? undefined;
        }

        const forwarded = await previewRemotes?.(request, server);
        if (forwarded !== undefined) {
          return forwarded ?? undefined;
        }
        return assets(request);
      },
      {
        parse: "none",
      },
    );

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

    if (cause instanceof ChefError) {
      throw cause;
    }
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
      process.env.NODE_ENV === "production"
        ? "Сервер приложения готов"
        : formatCommandSummary({ ...metadata, remotes, command, details }),
      {
        "event.action": "server_started",
        "server.address": host,
        "server.port": port,
        "service.name": metadata.application,
        "service.environment": process.env.NODE_ENV ?? metadata.mode,
      },
    );
  }

  return {
    close() {
      if (!metadata.silent) {
        logger.info("Сервер останавливается", {
          "event.action": "server_stopping",
        });
      }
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
      const timeout = setTimeout(() => process.exit(code), serverExitTimeoutMs);

      timeout.unref();

      try {
        await server.close();
        process.exitCode = code;
      } catch (error) {
        logger.error("Ошибка остановки Elysia", {
          error: error instanceof Error ? error : undefined,
        });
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
      { error: cause instanceof Error ? cause : undefined },
    );
    process.exitCode = 1;
  }
}
