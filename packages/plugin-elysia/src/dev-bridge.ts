import { prefixDeploymentPath } from "@micro-chef/runtime/internal";
import {
  readAppPrefix,
  readDeploymentPrefix,
  transformDeploymentHtml,
} from "./deployment";
import { createServer } from "node:http";
import type { Elysia } from "elysia";
import { ChefError } from "@micro-chef/core";
import { forwardingHeaders, type DevelopmentBridge } from "@micro-chef/server";

const maxQueuedHmrMessages = 32;

export function createCompilerBridge(
  bridge: DevelopmentBridge,
  websocketPath: string,
) {
  const deploymentPrefix = readDeploymentPrefix();
  const appPrefix = readAppPrefix();
  const externalPrefix = `${deploymentPrefix}${appPrefix}`;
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
  return {
    httpServer: internal,
    afterListen: () => bridge.afterListen(),
    async close() {
      for (const upstream of upstreams.values()) {
        upstream.socket.close();
      }

      upstreams.clear();

      for (const socket of sockets) {
        socket.destroy();
      }

      if (internal.listening) {
        await new Promise<void>((resolve, reject) =>
          internal.close((error) => (error ? reject(error) : resolve())),
        );
      }
    },

    async mount(app: Elysia) {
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

      mountHmr(app, address.port);
      return async (request: Request) => {
        const url = new URL(request.url);
        const upstreamRequest = new Request(
          `${origin}${url.pathname}${url.search}`,
          request,
        );
        const response = await fetch(upstreamRequest, {
          redirect: "manual",
          decompress: false,
        });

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
      };
    },
  };

  function mountHmr(app: Elysia, port: number) {
    app.ws(websocketPath, {
      open(ws) {
        const url = new URL(ws.data.request.url);
        const upstream = new WebSocket(
          `ws://127.0.0.1:${port}${externalPrefix}${url.pathname}${url.search}`,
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
        } else if (upstream.queue.length < maxQueuedHmrMessages) {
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
  }
}
