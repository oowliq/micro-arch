import type { Logger } from "@micro-chef/core";
import type { Elysia } from "elysia";
import { websocket } from "elysia/ws";
import type { ServerWebSocket, WebSocketHandler } from "bun";
import type { CspHeader } from "@micro-chef/server";
import { createHealthChecks } from "./health";
import {
  getProxyRegistration,
  releaseProxyResources,
} from "./proxy-registration";
import type { ResponseHeaderPolicy } from "./response-headers";

const connectionDrainTimeoutMs = 5_000;

// Elysia 1.4.32 bundles older Bun types; the dispatcher uses the same runtime sockets.
const dispatcher = websocket as unknown as WebSocketHandler<unknown>;

export function createServerLifecycle(
  app: Elysia,
  logger: Logger,
  csp?: CspHeader,
  responseHeaders?: ResponseHeaderPolicy,
) {
  const health = createHealthChecks(csp, logger, responseHeaders);
  const sockets = new Set<ServerWebSocket<unknown>>();
  let closing: Promise<void> | undefined;

  app.config.serve = {
    ...app.config.serve,
    routes: { ...app.config.serve?.routes, ...health.routes },
  };

  const stop = async (force: boolean) => {
    const server = app.server;
    if (!server) {
      await releaseProxyResources(app, logger);
      return;
    }

    for (const socket of sockets) {
      socket.close(1001, "Сервер останавливается");
    }
    const timeout = setTimeout(() => {
      void server.stop(true);
    }, connectionDrainTimeoutMs);
    try {
      await app.stop(force);
    } catch (error) {
      await releaseProxyResources(app, logger);
      throw error;
    } finally {
      clearTimeout(timeout);
      sockets.clear();
    }
    // Elysia invokes stop hooks without awaiting their promises.
    await getProxyRegistration(app)?.resources.disposeAsync();
  };

  return {
    markStarted: health.markStarted,
    websocket: {
      ...dispatcher,
      open(socket: ServerWebSocket<unknown>) {
        if (closing) {
          socket.close(1001, "Сервер останавливается");
          return;
        }
        sockets.add(socket);
        dispatcher.open?.(socket);
      },
      close(socket: ServerWebSocket<unknown>, code: number, reason: string) {
        sockets.delete(socket);
        dispatcher.close?.(socket, code, reason);
      },
    },
    close(force = false): Promise<void> {
      health.markStopping();
      closing ??= stop(force);
      return closing;
    },
  };
}
