import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
  type Server,
} from "node:http";
import { ArchError } from "@micro-arch/core";
import { createBackendHandler } from "./backends.js";
import type { BackendProxy } from "./types.js";
import { createApplication } from "./application.js";
import type { ServerConfiguration, ServerContext } from "./types.js";

interface DevelopmentBridge {
  middlewares(
    request: IncomingMessage,
    response: ServerResponse,
    next: (error?: unknown) => void,
  ): void;
  connectWebSocket(options: { server: Server }): void;
  afterListen(): Promise<void>;
}
export async function startDevelopment(
  options: ServerConfiguration,
  context: ServerContext,
  bridge: DevelopmentBridge,
  websocketPath: string,
  backends?: readonly BackendProxy[],
) {
  const proxy = createBackendHandler(backends, context.logger);
  const app = await createApplication(options, context);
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
  let closed = false;
  const close = async () => {
    if (closed) {
      return;
    }
    closed = true;
    for (const upstream of upstreams.values()) {
      upstream.socket.close();
    }
    upstreams.clear();
    try {
      if (app.server) {
        await app.stop(true);
      }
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
      throw new ArchError("Не удалось открыть внутренний dev-сервер", 1);
    }
    const origin = `http://127.0.0.1:${address.port}`;
    app.ws(websocketPath, {
      open(ws) {
        const upstream = new WebSocket(
          `${origin.replace("http:", "ws:")}${new URL(ws.data.request.url).pathname}${new URL(ws.data.request.url).search}`,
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
      async ({ request }: { request: Request }) => {
        const proxied = await proxy(request);
        if (proxied) {
          return proxied;
        }
        const url = new URL(request.url);
        const response = await fetch(
          new Request(`${origin}${url.pathname}${url.search}`, request),
          { redirect: "manual" },
        );
        const headers = new Headers(response.headers);
        headers.delete("content-encoding");
        headers.delete("content-length");
        return new Response(response.body, {
          status: response.status,
          headers,
        });
      },
      { parse: "none" },
    );
    app.listen({
      hostname: options.host,
      port: options.port,
      reusePort: false,
    });
    await bridge.afterListen();
    return { close, httpServer: internal };
  } catch (cause) {
    await close();
    throw new ArchError(
      `Не удалось запустить Elysia на ${options.host}:${options.port}`,
      1,
      { cause },
    );
  }
}
