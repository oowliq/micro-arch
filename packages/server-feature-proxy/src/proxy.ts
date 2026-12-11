import type { Logger } from "@micro-chef/core";
import { normalizeDeploymentPrefix } from "@micro-chef/runtime/internal";
import {
  createBackendTransport,
  createBackendWebSocketProxy,
  type BackendProxyServer,
  type ServerRequestHandler,
} from "@micro-chef/plugin-elysia/proxy";
import {
  parseManifest,
  requestLocalManifest,
  ManifestError,
  requestManifest,
} from "./manifest";
import { requestOrigin, withoutDeployment } from "./address";
import { upstreamHeaders, downstreamResponse } from "./headers";
import { createAuthRoutes, authRouteCookie } from "./auth-routes";
import {
  readGatewayPath,
  manifestFilename,
  gatewayHopHeader,
  sourceMount,
} from "./paths";

const hopHeader = "x-chef-feature-proxy";
// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject encoded path separators and control characters.
const invalidSegment = /[%\\/\u0000-\u001f\u007f]/;

interface Source {
  target?: string;
  forward?: ReturnType<typeof createBackendTransport>;
}

interface ManifestRequest {
  request: Request;
  next: ServerRequestHandler;
  origin: string;
  mount: string;
  publicMount: string;
  headers: Headers;
  signal: AbortSignal;
  gateway?: ReturnType<typeof readGatewayPath>;
}

export function createFeatureProxy(
  deploymentPrefix: string,
  logger: Logger,
  applicationPrefix = "",
) {
  const deployment = normalizeDeploymentPrefix(deploymentPrefix);
  const shutdown = new AbortController();
  const sockets = createBackendWebSocketProxy(logger);
  const appPrefix = normalizeDeploymentPrefix(applicationPrefix);
  const authRoutes = createAuthRoutes(deployment, appPrefix);
  let pendingManifests = 0;
  const legacySources = new Map<string, Promise<Source | undefined>>();

  function createSource(mount: string, target?: string): Source {
    return {
      target,
      forward: target
        ? createBackendTransport(
            [{ from: mount, to: target }],
            logger,
            sockets.upgrade,
            true,
          )
        : undefined,
    };
  }

  function publicResourceMount(
    context: Pick<ManifestRequest, "origin" | "publicMount" | "gateway">,
    target?: string,
  ) {
    const { gateway, origin, publicMount } = context;
    if (!gateway || !target) {
      return publicMount;
    }
    const source =
      target === `${origin}${deployment}${gateway.logicalMount}`
        ? "feature"
        : "default";
    return sourceMount(publicMount, source);
  }

  async function manifestResponse(
    context: ManifestRequest,
    target?: string,
  ): Promise<Response> {
    const { request, next, headers, signal, publicMount } = context;
    const query =
      context.gateway && context.gateway.resource !== manifestFilename
        ? ""
        : new URL(request.url).search;
    const response = target
      ? await requestManifest(
          `${target}${manifestFilename}${query}`,
          signal,
          headers,
        )
      : await requestLocalManifest(request, next, signal);
    if (!response) {
      throw new ManifestError(502);
    }
    let validated = response;
    const assetsMount = publicResourceMount(context, target);
    if (response.status === 200) {
      const manifest = await parseManifest(
        response,
        signal,
        context.gateway ? `${context.origin}${assetsMount}/` : undefined,
      );
      validated = new Response(manifest.body, { headers: manifest.headers });
    }
    const outgoing = target
      ? downstreamResponse(validated, target, assetsMount, publicMount)
      : new Response(validated.body, {
          status: validated.status,
          statusText: validated.statusText,
          headers: validated.headers,
        });
    outgoing.headers.set("cache-control", "no-store");
    return outgoing;
  }

  async function selectSource(
    context: ManifestRequest,
  ): Promise<{ source: Source; response: Response }> {
    const { origin, mount, signal, gateway } = context;
    let target = gateway
      ? `${origin}${gateway.source === "default" ? "" : deployment}${gateway.logicalMount}`
      : undefined;
    let response = await manifestResponse(context, target);
    if (response.status === 404 && !gateway?.source) {
      const cookies = response.headers.getSetCookie();
      await response.body?.cancel();
      target = `${origin}${gateway?.logicalMount ?? withoutDeployment(mount, deployment)}`;
      response = await manifestResponse(context, target);
      // A 404 may expire a session cookie; keep its headers only on this caller's response.
      const fallbackCookies = response.headers.getSetCookie();
      response.headers.delete("set-cookie");
      for (const cookie of [...cookies, ...fallbackCookies]) {
        response.headers.append("set-cookie", cookie);
      }
    }
    signal.throwIfAborted();
    const source = createSource(mount, target);
    return { source, response };
  }

  async function resolveLegacyManifest(
    context: ManifestRequest,
  ): Promise<{ source: Source; response: Response }> {
    const { signal, origin, mount } = context;
    const key = `${origin}${mount}`;
    while (true) {
      signal.throwIfAborted();
      const selection = legacySources.get(key);
      if (selection) {
        const source = await selection;
        signal.throwIfAborted();
        if (source) {
          return {
            source,
            response: await manifestResponse(context, source.target),
          };
        }
        // Another caller's unauthenticated/failed probe must not decide this request.
        continue;
      }
      if (legacySources.size >= 1024) {
        throw new ManifestError(503);
      }
      const pending = selectSource(context);
      const selected = pending.then(
        (result) =>
          result.response.status === 200 ? result.source : undefined,
        () => undefined,
      );
      legacySources.set(key, selected);
      void selected.then((source) => {
        if (!source && legacySources.get(key) === selected) {
          legacySources.delete(key);
        }
      });
      return pending;
    }
  }

  async function getManifest(context: ManifestRequest) {
    if (pendingManifests >= 16) {
      throw new ManifestError(503);
    }
    pendingManifests++;
    try {
      // Gateway manifests choose afresh; immutable source URLs keep older pages on their upstream.
      return await (context.gateway
        ? selectSource(context)
        : resolveLegacyManifest(context));
    } finally {
      pendingManifests--;
    }
  }

  return {
    async handle(
      request: Request,
      next: ServerRequestHandler,
      server?: BackendProxyServer | null,
    ): Promise<Response | null | undefined> {
      const { pathname } = new URL(request.url);
      if (!deployment) {
        return next(request);
      }
      let gateway: ReturnType<typeof readGatewayPath>;
      try {
        gateway = readGatewayPath(pathname);
      } catch {
        return new Response("Некорректный путь микрофронта", { status: 400 });
      }
      // Requests to a real application must reach its native handlers, even when
      // that application also inherits the feature module from its preset.
      if (!gateway && request.headers.has(gatewayHopHeader)) {
        return next(request);
      }
      const isManifest =
        (gateway
          ? gateway.resource === manifestFilename
          : pathname.endsWith(manifestFilename)) &&
        withoutDeployment(pathname, deployment) !== manifestFilename &&
        ["GET", "HEAD"].includes(request.method);
      if (
        !gateway &&
        (pathname.split("/").includes("__chef") ||
          (!isManifest &&
            legacySources.size === 0 &&
            !new Bun.CookieMap(request.headers.get("cookie") ?? "").get(
              authRouteCookie,
            )))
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
      const authRoute = authRoutes.resolve(request, origin);
      let mount =
        gateway?.resourceMount ??
        (isManifest
          ? pathname.slice(0, -manifestFilename.length)
          : (authRoute?.mount ?? ""));
      if (!isManifest && !gateway && !authRoute) {
        mount = pathname;
        while (mount && !legacySources.has(`${origin}${mount}`)) {
          mount = mount.slice(0, mount.lastIndexOf("/"));
        }
        if (!mount) {
          return next(request);
        }
      }
      try {
        for (const segment of (gateway?.resource ?? pathname).split("/")) {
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
      if (
        request.headers.has(hopHeader) ||
        request.headers.has(gatewayHopHeader)
      ) {
        return new Response("Обнаружен цикл feature-прокси", { status: 508 });
      }
      if (shutdown.signal.aborted) {
        return new Response("Feature-прокси остановлен", { status: 503 });
      }
      server?.timeout(request, 0);
      const key = `${origin}${mount}`;
      const logicalMount = gateway?.mount ?? mount;
      const publicMount = logicalMount.startsWith(`${deployment}/`)
        ? logicalMount
        : `${deployment}${gateway ? appPrefix : ""}${logicalMount}`;
      const headers = upstreamHeaders(
        request,
        gateway ? gatewayHopHeader : hopHeader,
      );
      try {
        let source =
          isManifest || gateway ? undefined : await legacySources.get(key);
        if (!isManifest && gateway?.source) {
          source = createSource(
            mount,
            `${origin}${gateway.source === "feature" ? deployment : ""}${gateway.logicalMount}`,
          );
        } else if (!isManifest && authRoute) {
          source = createSource(mount, authRoute.target);
        }
        let probeCookies: string[] = [];
        if (isManifest || (gateway && !source)) {
          if (isManifest && request.method === "HEAD" && !gateway) {
            return next(request);
          }
          const result = await getManifest({
            request,
            next,
            origin,
            mount,
            publicMount,
            headers,
            gateway,
            signal: AbortSignal.any([
              shutdown.signal,
              AbortSignal.timeout(30_000),
            ]),
          });
          const { response } = result;
          const isAuthResponse = [301, 302, 303, 307, 308, 401, 403].includes(
            response.status,
          );
          if (isAuthResponse && result.source.target) {
            const routeCookie = authRoutes.remember({
              origin,
              mount: logicalMount,
              publicMount,
              target: result.source.target,
            });
            response.headers.append("set-cookie", routeCookie);
          } else if (response.status === 200) {
            const expired = authRoutes.forget(request, origin);
            if (expired) {
              response.headers.append("set-cookie", expired);
            }
          }
          if (request.signal.aborted) {
            await response.body?.cancel();
            return new Response(null, { status: 499 });
          }
          if (isManifest) {
            if (request.method === "HEAD") {
              await response.body?.cancel();
              return new Response(null, {
                status: response.status,
                headers: response.headers,
              });
            }
            return response;
          }
          // Login/logout may precede the first authorized manifest. Probe only
          // the manifest; send the actual API request exactly once to that source.
          if (response.status !== 200 && !isAuthResponse) {
            return response;
          }
          source = result.source;
          probeCookies = response.headers.getSetCookie();
          await response.body?.cancel();
        }
        if (!source?.forward || !source.target) {
          return next(request);
        }
        const response = await source.forward(request, server, headers);
        if (!response) {
          return response;
        }
        const outgoing = downstreamResponse(
          response,
          source.target,
          publicResourceMount({ origin, gateway, publicMount }, source.target),
          publicMount,
        );
        if (probeCookies.length) {
          const responseCookies = outgoing.headers.getSetCookie();
          outgoing.headers.delete("set-cookie");
          for (const cookie of [...probeCookies, ...responseCookies]) {
            outgoing.headers.append("set-cookie", cookie);
          }
        }
        return outgoing;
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
      legacySources.clear();
    },
  };
}
