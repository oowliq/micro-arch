import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ChefError, type Logger } from "@micro-chef/core";
import type { DevelopmentRemote } from "./remotes";

function validateManifest(content: string): void {
  const manifest: unknown = JSON.parse(content);

  if (
    !manifest ||
    typeof manifest !== "object" ||
    !("metaData" in manifest) ||
    !manifest.metaData ||
    typeof manifest.metaData !== "object" ||
    !("publicPath" in manifest.metaData) ||
    manifest.metaData.publicPath !== "auto" ||
    "getPublicPath" in manifest.metaData
  ) {
    throw new ChefError(
      'Dev-прокси требует manifest с publicPath: "auto"; соберите remote с assetPrefix: "auto"',
    );
  }
}

function copyResponseHeaders(
  upstream: Response,
  response: ServerResponse,
  decodedManifest: boolean,
): void {
  const omitted = new Set([
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "set-cookie",
    ...(upstream.headers.get("connection") ?? "")
      .toLowerCase()
      .split(",")
      .map((name) => name.trim()),
  ]);

  // Only manifests are decoded for validation. Other resources retain their wire representation.
  if (decodedManifest) {
    omitted.add("content-encoding");
    omitted.add("content-length");
  }

  upstream.headers.forEach((value, name) => {
    if (!omitted.has(name)) {
      response.setHeader(name, value);
    }
  });
}

async function forwardResource(
  request: IncomingMessage,
  response: ServerResponse,
  remote: DevelopmentRemote,
  suffix: string,
  search: string,
  logger: Logger,
): Promise<void> {
  const cancelled = new AbortController();
  const timeout = AbortSignal.timeout(30_000);
  const signal = AbortSignal.any([cancelled.signal, timeout]);
  const cancel = () => cancelled.abort();

  response.once("close", cancel);

  try {
    const target = new URL(".", remote.upstream);

    target.pathname += suffix;
    target.search = search;

    const isManifest = target.pathname === remote.upstream.pathname;
    const upstream = await fetch(target, {
      method: isManifest ? "GET" : request.method,
      redirect: "manual",
      decompress: isManifest,
      signal,
    });

    if ([301, 302, 303, 307, 308].includes(upstream.status)) {
      await upstream.body?.cancel();
      throw new ChefError(
        "Dev-прокси не поддерживает redirect; укажите конечный entry и пути ресурсов",
      );
    }

    let manifest: string | undefined;

    if (isManifest && upstream.ok) {
      manifest = await upstream.text();
      validateManifest(manifest);
    }

    response.statusCode = upstream.status;
    copyResponseHeaders(upstream, response, isManifest);

    if (request.method === "HEAD") {
      if (manifest === undefined) {
        await upstream.body?.cancel();
      }

      response.end();
    } else if (manifest !== undefined) {
      response.end(manifest);
    } else if (upstream.body) {
      await pipeline(Readable.from(upstream.body), response, { signal });
    } else {
      response.end();
    }
  } catch (error) {
    if (cancelled.signal.aborted) {
      return;
    }

    let message = timeout.aborted
      ? "Превышено время ожидания remote"
      : "Не удалось получить ресурс remote";

    if (error instanceof ChefError) {
      message = error.message;
    }

    logger.error(`${remote.name}: ${message}`);

    if (response.headersSent) {
      response.destroy();
    } else {
      response.statusCode = timeout.aborted ? 504 : 502;
      response.end(`${remote.name}: ${message}`);
    }
  } finally {
    response.off("close", cancel);
  }
}

export function createFederationProxy(
  remotes: readonly DevelopmentRemote[],
  logger: Logger,
) {
  return (
    request: IncomingMessage,
    response: ServerResponse,
    next: () => void,
  ): void => {
    const url = new URL(request.url ?? "/", "http://chef.invalid");
    const remote = remotes.find(({ prefix }) =>
      url.pathname.startsWith(prefix),
    );

    if (!remote) {
      next();
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      response.statusCode = 405;
      response.setHeader("allow", "GET, HEAD");
      response.end("Прокси микрофронтов поддерживает только GET и HEAD");
      return;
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
      response.statusCode = 400;
      response.end("Некорректный путь ресурса микрофронта");
      return;
    }

    void forwardResource(request, response, remote, suffix, url.search, logger);
  };
}
