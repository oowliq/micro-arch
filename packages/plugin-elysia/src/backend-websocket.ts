import type { Server, ServerWebSocket } from "bun";
import type { Logger } from "@micro-chef/core";
import { forwardingHeaders, requestLogFields } from "@micro-chef/server";
import { WebSocketClient } from "./websocket-client";

type BackendSocket = ServerWebSocket<BackendSocketData>;

// Elysia's public websocket dispatcher invokes these per-connection callbacks.
interface BackendSocketData {
  open(socket: BackendSocket): void;
  message(socket: BackendSocket, message: string | Buffer): void;
  close(socket: BackendSocket, code: number, reason: string): void;
}

export type BackendProxyServer = Pick<
  Server<BackendSocketData>,
  "upgrade" | "timeout"
>;

export type BackendUpgrade = (
  request: Request,
  target: string,
  server: BackendProxyServer,
  headers?: Headers,
) => Promise<Response | undefined>;

const bufferLimit = 1024 * 1024;

function relayCloseCode(code: number) {
  if (code === 1005) {
    return 1000;
  }

  return code === 1006 || code === 1015 ? 1011 : code;
}

export function createBackendWebSocketProxy(logger: Logger) {
  const connections = new Set<() => void>();
  let closed = false;

  const upgrade: BackendUpgrade = async (
    request,
    target,
    server,
    requestHeaders,
  ) => {
    if (closed || request.signal.aborted) {
      return new Response("Backend недоступен", { status: 502 });
    }

    let upstream: Bun.WebSocket;

    try {
      const url = new URL(target);

      if (url.protocol === "http:") {
        url.protocol = "ws:";
      } else if (url.protocol === "https:") {
        url.protocol = "wss:";
      }

      const headers = forwardingHeaders(requestHeaders ?? request.headers);
      const protocols = (request.headers.get("sec-websocket-protocol") ?? "")
        .split(",")
        .map((protocol) => protocol.trim())
        .filter(Boolean);

      for (const name of [
        "host",
        "content-length",
        "sec-websocket-key",
        "sec-websocket-version",
        "sec-websocket-protocol",
        "sec-websocket-extensions",
        "sec-websocket-accept",
      ]) {
        headers.delete(name);
      }

      upstream = new WebSocketClient(url, { headers, protocols });
      upstream.binaryType = "arraybuffer";
    } catch (error) {
      logger.error("Не удалось подключиться к WebSocket backend", {
        ...requestLogFields(request),
        "event.action": "websocket_error",
        error: error instanceof Error ? error : undefined,
      });
      return new Response("Backend недоступен", { status: 502 });
    }

    return new Promise<Response | undefined>((resolve) => {
      let downstream: BackendSocket | undefined;
      const queue: Array<string | ArrayBuffer> = [];
      let queuedBytes = 0;
      let upgraded = false;
      const finishHandshake = (response?: Response) => {
        clearTimeout(timeout);
        request.signal.removeEventListener("abort", cancel);
        resolve(response);
      };
      const cancel = () => {
        finishHandshake(new Response("Backend недоступен", { status: 502 }));
        upstream.terminate();
        downstream?.terminate();
        connections.delete(cancel);
      };
      const fail = (status: number) => {
        logger.error(
          status === 504
            ? "Превышено время подключения к WebSocket backend"
            : "Ошибка соединения с WebSocket backend",
          { ...requestLogFields(request), "event.action": "websocket_error" },
        );
        finishHandshake(new Response("Backend недоступен", { status }));
        downstream?.close(1011, "Ошибка WebSocket backend");
        upstream.terminate();
        connections.delete(cancel);
      };
      const timeout = setTimeout(() => fail(504), 30_000);

      connections.add(cancel);
      request.signal.addEventListener("abort", cancel, { once: true });

      const send = (socket: BackendSocket, message: string | ArrayBuffer) => {
        socket.send(message);
        if (socket.getBufferedAmount() > bufferLimit) {
          cancel();
        }
      };

      upstream.onopen = () => {
        const headers = new Headers();

        if (upstream.protocol) {
          headers.set("sec-websocket-protocol", upstream.protocol);
        }

        upgraded = server.upgrade(request, {
          headers,
          data: {
            open(socket) {
              downstream = socket;
              for (const message of queue) {
                send(socket, message);
              }
              queue.length = 0;
            },
            message(_socket, message) {
              if (upstream.readyState !== WebSocket.OPEN) {
                return;
              }

              upstream.send(message);
              if (upstream.bufferedAmount > bufferLimit) {
                cancel();
              }
            },
            close(_socket, code, reason) {
              upstream.close(relayCloseCode(code), reason);
            },
          },
        });

        if (!upgraded) {
          cancel();
          return;
        }

        finishHandshake();
      };
      upstream.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
        if (downstream) {
          send(downstream, event.data);
          return;
        }

        queuedBytes +=
          typeof event.data === "string"
            ? Buffer.byteLength(event.data)
            : event.data.byteLength;
        if (queuedBytes > bufferLimit) {
          cancel();
          return;
        }

        queue.push(event.data);
      };
      upstream.onclose = (event) => {
        if (!upgraded) {
          finishHandshake(new Response("Backend недоступен", { status: 502 }));
        }

        downstream?.close(relayCloseCode(event.code), event.reason);
        connections.delete(cancel);
      };
      upstream.onerror = () => fail(502);
    });
  };

  return {
    upgrade,
    close() {
      closed = true;
      for (const cancel of connections) {
        cancel();
      }
    },
  };
}
