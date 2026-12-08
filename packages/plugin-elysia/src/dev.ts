import { prefixDeploymentPath } from "@micro-chef/runtime/internal";
import {
  readAppPrefix,
  readDeploymentPrefix,
  transformDeploymentHtml,
} from "./deployment";
import {
  createResourceProxyHandler,
  filterServerLogger,
  type ResourceProxy,
} from "@micro-chef/server";
import { createServer } from "node:http";
import type { DevelopmentBridge, CspHeader } from "@micro-chef/server";
import { ChefError } from "@micro-chef/core";
import { createBackendHandler, forwardingHeaders } from "./backends";
import { createApplication } from "./application";
import { createServerLifecycle } from "./lifecycle";
import { createResponseHeaderPolicy } from "./response-headers";
import { createBackendWebSocketProxy } from "./backend-websocket";
import { createRemoteServerProxy } from "./remote-server-proxy";
import type {
  BackendProxy,
  ServerConfiguration,
  ServerContext,
  ServerModule,
} from "./types";

export async function startDevelopment(
  options: ServerConfiguration,
  context: ServerContext,
  bridge: DevelopmentBridge,
  websocketPath: string,
  backends?: readonly BackendProxy[],
  configuration?: ServerModule | ServerModule[],
  csp?: CspHeader,
  basePath = "",
  resourceProxies: readonly ResourceProxy[] = [],
) {
  context = {
    ...context,
    logger: filterServerLogger(context.logger, context.logLevel),
  };
  const deploymentPrefix = readDeploymentPrefix();
  const appPrefix = readAppPrefix();
  const externalPrefix = `${deploymentPrefix}${appPrefix}`;
  const responseHeaders = createResponseHeaderPolicy(options.headers, backends);
  const resources = createResourceProxyHandler(resourceProxies, context.logger);
  const websockets = createBackendWebSocketProxy(context.logger);
  const remoteServers = createRemoteServerProxy(
    resourceProxies,
    context.logger,
    websockets.upgrade,
  );
  const remotePublicPaths = createRemoteServerProxy(
    resourceProxies,
    context.logger,
    websockets.upgrade,
    "public",
  );
  const proxy = createBackendHandler(
    backends,
    context.logger,
    websockets.upgrade,
    true,
    responseHeaders,
  );
  const app = await createApplication(
    configuration,
    context,
    csp,
    basePath,
    responseHeaders,
  );
  const lifecycle = createServerLifecycle(
    app,
    context.logger,
    csp,
    responseHeaders,
  );
  const internal = createServer((request, response) => {
    bridge.middlewares(request, response, (error) => {
      response.statusCode = error ? 500 : 404;
      response.end(error ? "Ошибка сервера разработки" : "Не найдено");
    });
  });
  const sockets = new Set<import("node:net").Socket>();

  internal.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  const upstreams = new Map<string, { socket: WebSocket; queue: string[] }>();
  let closing: Promise<void> | undefined;

  const stop = async (force: boolean) => {
    const stopped = lifecycle.close(force);
    websockets.close();

    for (const upstream of upstreams.values()) {
      upstream.socket.close();
    }

    upstreams.clear();

    try {
      await stopped;
    } finally {
      for (const socket of sockets) {
        socket.destroy();
      }

      if (internal.listening) {
        await new Promise<void>((resolve, reject) =>
          internal.close((error) => (error ? reject(error) : resolve())),
        );
      }
    }
  };

  const close = (force = false) => {
    closing ??= stop(force);
    return closing;
  };

  try {
    bridge.connectWebSocket({ server: internal });
    await new Promise<void>((resolve, reject) => {
      internal.once("error", reject);
      internal.listen(0, "127.0.0.1", () => {
        internal.off("error", reject);
        resolve();
      });
    });
    const address = internal.address();

    if (!address || typeof address === "string") {
      throw new ChefError("Не удалось открыть внутренний dev-сервер", 1);
    }

    const origin = `http://127.0.0.1:${address.port}`;

    app.ws(websocketPath, {
      open(ws) {
        const url = new URL(ws.data.request.url);
        const upstream = new WebSocket(
          `ws://127.0.0.1:${address.port}${externalPrefix}${url.pathname}${url.search}`,
        );
        const connection = { socket: upstream, queue: [] as string[] };

        upstreams.set(ws.id, connection);

        upstream.onopen = () => {
          for (const message of connection.queue) {
            upstream.send(message);
          }

          connection.queue.length = 0;
        };

        upstream.onmessage = (event) => {
          ws.raw.send(event.data);
        };

        upstream.onclose = () => {
          ws.close();
          upstreams.delete(ws.id);
        };

        upstream.onerror = () => {
          ws.close(1011, "Ошибка HMR");
        };
      },

      message(ws, message) {
        const upstream = upstreams.get(ws.id);

        if (!upstream) {
          return;
        }

        const data =
          typeof message === "string" ? message : JSON.stringify(message);

        if (upstream.socket.readyState === WebSocket.OPEN) {
          upstream.socket.send(data);
        } else if (upstream.queue.length < 32) {
          upstream.queue.push(data);
        } else {
          ws.close(1009, "Слишком много сообщений");
        }
      },

      close(ws) {
        upstreams.get(ws.id)?.socket.close();
        upstreams.delete(ws.id);
      },
    });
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

        const remotePublic = await remotePublicPaths(request, server);
        if (remotePublic !== undefined) {
          return remotePublic ?? undefined;
        }

        const url = new URL(request.url);
        const upstreamRequest = new Request(
          `${origin}${url.pathname}${url.search}`,
          request,
        );
        const response = await fetch(
          responseHeaders.prepareFrontendRequest(upstreamRequest),
          {
            redirect: "manual",
            decompress: false,
          },
        );

        const headers = forwardingHeaders(response.headers);
        const location = headers.get("Location");

        // Only Rsbuild responses reach this bridge; backend and user redirects retain their contract.
        if (
          externalPrefix &&
          response.status >= 300 &&
          response.status < 400 &&
          location?.startsWith("/") &&
          !location.startsWith("//")
        ) {
          headers.set(
            "Location",
            prefixDeploymentPath(externalPrefix, location),
          );
        }

        const forwarded = new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });

        return transformDeploymentHtml(forwarded, deploymentPrefix, appPrefix);
      },
      { parse: "none" },
    );
    app.listen({
      hostname: options.host,
      port: options.port,
      reusePort: false,
      websocket: lifecycle.websocket,
    });
    await bridge.afterListen();
    lifecycle.markStarted();

    return { close, httpServer: internal };
  } catch (cause) {
    await close(true);

    throw new ChefError(
      `Не удалось запустить Elysia на ${options.host}:${options.port}`,
      1,
      { cause },
    );
  }
}
