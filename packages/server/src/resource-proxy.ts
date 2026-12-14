import { ChefError, type Logger } from "@micro-chef/core";
import type { ResourceProxy } from "./types";
import { requestLogFields } from "./request-logging";
import { forwardingHeaders } from "./http-headers";

const resourceTimeoutMs = 30_000;
const maxManifestMiB = 2;
const maxManifestBytes = maxManifestMiB * 1024 * 1024;

export function createResourceProxyHandler(
  mappings: readonly ResourceProxy[] = [],
  logger: Logger,
  onManifest?: (manifest: unknown, remote: ResourceProxy) => void,
  isManifest?: (upstream: URL) => boolean,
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

    const timeout = AbortSignal.timeout(resourceTimeoutMs);

    try {
      const target = new URL(".", remote.upstream);

      target.pathname += suffix;
      target.search = url.search;

      const inspectManifest =
        onManifest &&
        request.method === "GET" &&
        (target.pathname === new URL(remote.upstream).pathname ||
          isManifest?.(target));

      const upstream = await fetch(target, {
        method: request.method,
        redirect: "manual",
        decompress: Boolean(inspectManifest),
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

      if (inspectManifest && upstream.ok) {
        const body = await readRemoteManifest(upstream);
        let manifest: unknown;
        try {
          manifest = JSON.parse(new TextDecoder().decode(body));
        } catch {
          throw new ChefError("Некорректный JSON манифеста микрофронта");
        }
        onManifest(manifest, { ...remote, upstream: target.href });
        for (const name of [
          "content-encoding",
          "content-length",
          "etag",
          "last-modified",
        ]) {
          headers.delete(name);
        }
        headers.set("cache-control", "no-store");
        return new Response(body, { status: upstream.status, headers });
      }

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

export async function readRemoteManifest(
  response: Response,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  const cancel = () => {
    void reader?.cancel(signal?.reason).catch(() => {});
  };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    if (signal?.aborted) {
      cancel();
      signal.throwIfAborted();
    }
    while (reader) {
      const chunk = await reader.read();
      signal?.throwIfAborted();
      if (chunk.done) {
        break;
      }
      length += chunk.value.byteLength;
      if (length > maxManifestBytes) {
        await reader.cancel();
        throw new ChefError(
          `Манифест микрофронта превышает ${maxManifestMiB} MiB`,
        );
      }
      chunks.push(chunk.value);
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    reader?.releaseLock();
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
