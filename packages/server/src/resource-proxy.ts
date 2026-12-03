import { ChefError, type Logger } from "@micro-chef/core";
import type { ResourceProxy } from "./types";
import { requestLogFields } from "./request-logging";
import { forwardingHeaders } from "./http-headers";

export function createResourceProxyHandler(
  mappings: readonly ResourceProxy[] = [],
  logger: Logger,
) {
  return async (request: Request): Promise<Response | undefined> => {
    const url = new URL(request.url);
    const remote = mappings.find(({ prefix }) =>
      url.pathname.startsWith(prefix),
    );

    if (!remote) {
      return undefined;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(
        "Прокси микрофронтов поддерживает только GET и HEAD",
        {
          status: 405,
          headers: { allow: "GET, HEAD" },
        },
      );
    }

    const suffix = url.pathname.slice(remote.prefix.length);

    try {
      if (
        !suffix ||
        suffix.split("/").some((segment) => {
          const decoded = decodeURIComponent(segment);
          return decoded === "." || decoded === ".." || /[\\/]/.test(decoded);
        })
      ) {
        throw new Error("Invalid resource path");
      }
    } catch {
      return new Response("Некорректный путь ресурса микрофронта", {
        status: 400,
      });
    }

    const timeout = AbortSignal.timeout(30_000);

    try {
      const target = new URL(".", remote.upstream);

      target.pathname += suffix;
      target.search = url.search;

      const upstream = await fetch(target, {
        method: request.method,
        redirect: "manual",
        decompress: false,
        signal: AbortSignal.any([request.signal, timeout]),
      });

      if ([301, 302, 303, 307, 308].includes(upstream.status)) {
        await upstream.body?.cancel();
        throw new ChefError(
          "Прокси микрофронтов не поддерживает redirect; укажите конечный entry и пути ресурсов",
        );
      }

      if (request.method === "HEAD") {
        await upstream.body?.cancel();
      }

      const headers = forwardingHeaders(upstream.headers);

      headers.delete("set-cookie");

      return new Response(request.method === "HEAD" ? null : upstream.body, {
        status: upstream.status,
        headers,
      });
    } catch (error) {
      if (request.signal.aborted) {
        throw error;
      }

      let message = timeout.aborted
        ? "Превышено время ожидания remote"
        : "Не удалось получить ресурс remote";

      if (error instanceof ChefError) {
        message = error.message;
      }

      logger.error(`${remote.name}: ${message}`, {
        ...requestLogFields(request),
        "event.action": "proxy_error",
        error: error instanceof Error ? error : undefined,
      });

      return new Response(`${remote.name}: ${message}`, {
        status: timeout.aborted ? 504 : 502,
      });
    }
  };
}
