import { forwardingHeaders } from "@micro-chef/server";
import type { Logger } from "@micro-chef/core";
import { normalizeDeploymentPrefix } from "@micro-chef/runtime/internal";
import {
  createBackendTransport,
  createBackendWebSocketProxy,
  type BackendProxyServer,
  type ServerRequestHandler,
} from "@micro-chef/plugin-elysia/proxy";
import {
  loadManifest,
  parseManifest,
  awaitManifestResponse,
  ManifestError,
} from "./manifest";
import { requestOrigin, withoutDeployment } from "./address";

const hopHeader = "x-chef-feature-proxy";
const manifestFilename = "/mf-manifest.json";
// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject encoded path separators and control characters.
const invalidSegment = /[%\\/\u0000-\u001f\u007f]/;

export function createFeatureProxy(deploymentPrefix: string, logger: Logger) {
  const deployment = normalizeDeploymentPrefix(deploymentPrefix);
  const shutdown = new AbortController();
  const sockets = createBackendWebSocketProxy(logger);
  let manifestBytes = 0;
  let pendingSelections = 0;
  const selections = new Map<string, ReturnType<typeof selectSource>>();

  async function selectSource(
    request: Request,
    next: ServerRequestHandler,
    origin: string,
    mount: string,
  ) {
    const signal = AbortSignal.any([
      shutdown.signal,
      AbortSignal.timeout(30_000),
    ]);
    const validators = new Map<string, string>();
    for (const name of [
      "if-none-match",
      "if-modified-since",
      "if-match",
      "if-unmodified-since",
      "if-range",
      "range",
    ]) {
      const value = request.headers.get(name);
      if (value !== null) {
        validators.set(name, value);
        request.headers.delete(name);
      }
    }
    let feature: Response | undefined;
    try {
      // Native Bun routes attach params to this exact Request; never clone or change its method.
      feature = await awaitManifestResponse(next(request), signal);
    } finally {
      for (const [name, value] of validators) {
        request.headers.set(name, value);
      }
    }
    if (!feature) {
      throw new ManifestError(502);
    }
    let forward: ReturnType<typeof createBackendTransport> | undefined;
    let manifest: Awaited<ReturnType<typeof parseManifest>>;
    if (feature.status === 404) {
      await feature.body?.cancel();
      const target = `${origin}${withoutDeployment(mount, deployment)}`;
      manifest = await loadManifest(
        `${target}${manifestFilename}${new URL(request.url).search}`,
        signal,
      );
      forward = createBackendTransport(
        [{ from: mount, to: target }],
        logger,
        sockets.upgrade,
        false,
      );
    } else {
      manifest = await parseManifest(feature, signal);
    }
    signal.throwIfAborted();
    if (manifestBytes + manifest.body.byteLength > 16 * 1024 * 1024) {
      throw new ManifestError(503);
    }
    manifestBytes += manifest.body.byteLength;
    return { manifest, forward };
  }

  return {
    async handle(
      request: Request,
      next: ServerRequestHandler,
      server?: BackendProxyServer | null,
    ): Promise<Response | null | undefined> {
      const { pathname } = new URL(request.url);
      const isManifest =
        pathname.endsWith(manifestFilename) &&
        withoutDeployment(pathname, deployment) !== manifestFilename &&
        ["GET", "HEAD"].includes(request.method);
      if (
        !deployment ||
        pathname.split("/").includes("__chef") ||
        (!isManifest && selections.size === 0)
      ) {
        return next(request);
      }
      let origin: string;
      try {
        origin = requestOrigin(request);
      } catch {
        return new Response("Некорректный внешний адрес запроса", {
          status: 400,
        });
      }
      let mount = isManifest ? pathname.slice(0, -manifestFilename.length) : "";
      if (!isManifest) {
        mount = pathname;
        while (mount && !selections.has(`${origin}${mount}`)) {
          mount = mount.slice(0, mount.lastIndexOf("/"));
        }
        if (!mount) {
          return next(request);
        }
      }
      try {
        for (const segment of pathname.split("/")) {
          const decoded = decodeURIComponent(segment);
          if (
            decoded === "." ||
            decoded === ".." ||
            invalidSegment.test(decoded)
          ) {
            throw new Error();
          }
        }
      } catch {
        return new Response("Некорректный путь микрофронта", { status: 400 });
      }
      if (request.headers.has(hopHeader)) {
        return new Response("Обнаружен цикл feature-прокси", { status: 508 });
      }
      if (shutdown.signal.aborted) {
        return new Response("Feature-прокси остановлен", { status: 503 });
      }
      server?.timeout(request, 0);
      const key = `${origin}${mount}`;
      let selection = selections.get(key);
      if (!selection) {
        // A cold HEAD has no body to validate; preserve its native route and defer selection to GET.
        if (request.method === "HEAD") {
          return next(request);
        }
        if (selections.size >= 1024 || pendingSelections >= 16) {
          return new Response("Достигнут лимит приложений feature-прокси", {
            status: 503,
          });
        }
        pendingSelections++;
        const source = selectSource(request, next, origin, mount).finally(
          () => {
            pendingSelections--;
          },
        );
        selection = source;
        selections.set(key, source);
        void source.catch(() => selections.delete(key));
      }
      try {
        const source = await selection;
        if (request.signal.aborted) {
          return new Response(null, { status: 499 });
        }
        if (isManifest) {
          return new Response(
            request.method === "HEAD" ? null : source.manifest.body.slice(),
            { headers: source.manifest.headers },
          );
        }
        if (!source.forward) {
          return next(request);
        }
        const headers = forwardingHeaders(request.headers);
        // Do not replay ingress headers into the upstream routing layer.
        for (const name of [
          "forwarded",
          "x-forwarded-host",
          "x-forwarded-proto",
          "x-forwarded-for",
        ]) {
          headers.delete(name);
        }
        headers.set(hopHeader, "1");
        return source.forward(request, server, headers);
      } catch (error) {
        let status = 502;
        if (error instanceof ManifestError) {
          status = error.status;
        } else if (
          error instanceof DOMException &&
          error.name === "TimeoutError"
        ) {
          status = 504;
        } else if (shutdown.signal.aborted) {
          status = 503;
        }
        logger.error(`Feature-прокси: не удалось выбрать источник ${mount}`, {
          "http.response.status_code": status,
        });
        return new Response("Не удалось получить manifest микрофронта", {
          status,
          headers: { "cache-control": "no-store" },
        });
      }
    },
    close() {
      shutdown.abort();
      sockets.close();
      selections.clear();
      manifestBytes = 0;
    },
  };
}
