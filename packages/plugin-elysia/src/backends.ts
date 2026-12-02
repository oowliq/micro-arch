import type { Logger } from "@micro-chef/core";
import type { BackendProxy } from "./types";
import { normalizeBackends } from "@micro-chef/server";
export { normalizeBackends } from "@micro-chef/server";

export function forwardingHeaders(input: Headers): Headers {
  const headers = new Headers(input);

  for (const name of (headers.get("connection") ?? "").split(",")) {
    if (name.trim()) {
      headers.delete(name.trim());
    }
  }

  for (const name of [
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
  ]) {
    headers.delete(name);
  }

  return headers;
}

export function createBackendHandler(
  backends: readonly BackendProxy[] | undefined,
  logger: Logger,
) {
  const mappings = normalizeBackends(backends).sort(
    (left, right) => right.from.length - left.from.length,
  );

  return async (request: Request): Promise<Response | undefined> => {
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

    if (request.headers.get("upgrade")) {
      return new Response("WebSocket для backends не поддерживается", {
        status: 501,
      });
    }

    const suffix =
      backend.from === "/"
        ? url.pathname
        : url.pathname.slice(backend.from.length);
    const target = `${backend.to}${suffix}${url.search}`;
    const headers = forwardingHeaders(request.headers);

    headers.delete("host");
    headers.delete("content-length");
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
