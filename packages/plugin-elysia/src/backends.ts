import type { Logger } from "@micro-chef/core";
import type { BackendProxy } from "./types";
import type { ResponseHeaderPolicy } from "./response-headers";
import type { BackendUpgrade, BackendProxyServer } from "./backend-websocket";
import {
  awaitBackendTarget,
  type BackendTargetResolver,
} from "./backend-target";
import {
  normalizeBackends,
  forwardingHeaders,
  requestLogFields,
} from "@micro-chef/server";
export {
  normalizeBackends,
  forwardingHeaders,
  requestLogFields,
} from "@micro-chef/server";

const backendResponseTimeoutMs = 30_000;

export function createBackendHandler(
  backends: readonly BackendProxy[] | undefined,
  logger: Logger,
  upgrade?: BackendUpgrade,
  forwardCredentials = true,
  responseHeaders?: ResponseHeaderPolicy,
  resolveTarget?: BackendTargetResolver,
) {
  return createBackendTransport(
    normalizeBackends(backends),
    logger,
    upgrade,
    forwardCredentials,
    responseHeaders,
    resolveTarget,
  );
}

/** Internal transport for mappings already resolved by Chef configuration or remote URLs. */
export function createBackendTransport(
  backends: readonly BackendProxy[],
  logger: Logger,
  upgrade?: BackendUpgrade,
  forwardCredentials = true,
  responseHeaders?: ResponseHeaderPolicy,
  resolveTarget?: BackendTargetResolver,
) {
  const mappings = [...backends].sort(
    (left, right) => right.from.length - left.from.length,
  );

  // null means that the request was upgraded and needs no HTTP response.
  return async (
    request: Request,
    server?: BackendProxyServer | null,
    requestHeaders?: Headers,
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

    responseHeaders?.selectBackend(request, backend);

    const suffix =
      backend.from === "/"
        ? url.pathname
        : url.pathname.slice(backend.from.length);
    let target = `${backend.to}${suffix}${url.search}`;

    const headers = forwardingHeaders(requestHeaders ?? request.headers);
    headers.delete("host");
    headers.delete("content-length");
    if (!forwardCredentials) {
      headers.delete("cookie");
      headers.delete("authorization");
      headers.delete("proxy-authorization");
    }

    const websocket =
      request.headers.get("upgrade")?.toLowerCase() === "websocket";
    if (websocket && (!upgrade || !server || request.method !== "GET")) {
      return new Response("Некорректный WebSocket-запрос", { status: 400 });
    }

    // The deadline covers resolution and HTTP headers, never a response stream's lifetime.
    const timeout = new AbortController();
    const deadline = setTimeout(
      () => timeout.abort(),
      backendResponseTimeoutMs,
    );
    deadline.unref();
    server?.timeout(request, 0);

    try {
      const signal = AbortSignal.any([request.signal, timeout.signal]);
      signal.throwIfAborted();
      if (resolveTarget) {
        target = await awaitBackendTarget(
          resolveTarget(target, signal),
          signal,
        );
      }
      if (websocket && upgrade && server) {
        return (
          (await upgrade(request, target, server, headers, signal)) ?? null
        );
      }
      const response = await fetch(target, {
        method: request.method,
        headers,
        body:
          request.method === "GET" || request.method === "HEAD"
            ? undefined
            : request.body,
        signal,
        redirect: "manual",
        decompress: false,
      });
      const responseHeaders = forwardingHeaders(response.headers);
      responseHeaders.set("X-Accel-Buffering", "no");
      if (!forwardCredentials) {
        responseHeaders.delete("set-cookie");
      }

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
      });
    } catch (error) {
      if (request.signal.aborted) {
        return new Response(null, {
          status: 499,
          headers: { "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
        });
      }
      logger.error(
        timeout.signal.aborted
          ? "Превышено время ожидания backend"
          : "Не удалось выполнить запрос к backend",
        {
          ...requestLogFields(request),
          "event.action": "proxy_error",
          error: error instanceof Error ? error : undefined,
        },
      );

      return new Response(
        timeout.signal.aborted
          ? "Превышено время ожидания backend"
          : "Backend недоступен",
        {
          status: timeout.signal.aborted ? 504 : 502,
          headers: { "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
        },
      );
    } finally {
      clearTimeout(deadline);
    }
  };
}
