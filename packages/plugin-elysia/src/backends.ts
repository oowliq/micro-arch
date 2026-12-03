import type { Logger } from "@micro-chef/core";
import type { BackendProxy } from "./types";
import type {
  BackendUpgrade,
  BackendWebSocketServer,
} from "./backend-websocket";
import { normalizeBackends, forwardingHeaders } from "@micro-chef/server";
export { normalizeBackends, forwardingHeaders } from "@micro-chef/server";

export function createBackendHandler(
  backends: readonly BackendProxy[] | undefined,
  logger: Logger,
  upgrade?: BackendUpgrade,
  forwardCredentials = true,
) {
  return createBackendTransport(
    normalizeBackends(backends),
    logger,
    upgrade,
    forwardCredentials,
  );
}

/** Internal transport for mappings already resolved by Chef configuration or remote URLs. */
export function createBackendTransport(
  backends: readonly BackendProxy[],
  logger: Logger,
  upgrade?: BackendUpgrade,
  forwardCredentials = true,
) {
  const mappings = [...backends].sort(
    (left, right) => right.from.length - left.from.length,
  );

  // null means that the request was upgraded and needs no HTTP response.
  return async (
    request: Request,
    server?: BackendWebSocketServer | null,
  ): Promise<Response | undefined | null> => {
    const url = new URL(request.url);
    const backend = mappings.find(
      ({ from }) =>
        from === "/" ||
        url.pathname === from ||
        url.pathname.startsWith(`${from}/`),
    );

    if (!backend) {
      return undefined;
    }

    const suffix =
      backend.from === "/"
        ? url.pathname
        : url.pathname.slice(backend.from.length);
    const target = `${backend.to}${suffix}${url.search}`;

    const headers = forwardingHeaders(request.headers);
    headers.delete("host");
    headers.delete("content-length");
    if (!forwardCredentials) {
      headers.delete("cookie");
      headers.delete("authorization");
      headers.delete("proxy-authorization");
    }

    if (request.headers.get("upgrade")?.toLowerCase() === "websocket") {
      if (!upgrade || !server || request.method !== "GET") {
        return new Response("Некорректный WebSocket-запрос", { status: 400 });
      }

      return (await upgrade(request, target, server, headers)) ?? null;
    }

    const timeout = AbortSignal.timeout(30_000);

    try {
      const response = await fetch(target, {
        method: request.method,
        headers,
        body:
          request.method === "GET" || request.method === "HEAD"
            ? undefined
            : request.body,
        signal: AbortSignal.any([request.signal, timeout]),
        redirect: "manual",
        decompress: false,
      });
      const responseHeaders = forwardingHeaders(response.headers);
      if (!forwardCredentials) {
        responseHeaders.delete("set-cookie");
      }

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
      });
    } catch {
      logger.error(
        timeout.aborted
          ? "Превышено время ожидания backend"
          : "Не удалось выполнить запрос к backend",
      );

      return new Response(
        timeout.aborted
          ? "Превышено время ожидания backend"
          : "Backend недоступен",
        { status: timeout.aborted ? 504 : 502 },
      );
    }
  };
}
