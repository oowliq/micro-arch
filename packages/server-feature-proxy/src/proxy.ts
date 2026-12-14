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
import { withoutDeployment } from "./address";
import { downstreamResponse } from "./headers";
import { createAuthRoutes } from "./auth-routes";
import { manifestFilename, sourceMount } from "./paths";
import { resolveProxyRoute, type ProxyRoute } from "./proxy-route";

const maxLegacySources = 1024;
const maxPendingManifests = 16;
const manifestTimeoutMs = 30_000;

interface Source {
  target?: string;
  forward?: ReturnType<typeof createBackendTransport>;
}

interface ManifestRequest extends ProxyRoute {
  request: Request;
  next: ServerRequestHandler;
  signal: AbortSignal;
}

function prependCookies(response: Response, cookies: string[]) {
  if (!cookies.length) {
    return;
  }
  const current = response.headers.getSetCookie();
  response.headers.delete("set-cookie");
  for (const cookie of [...cookies, ...current]) {
    response.headers.append("set-cookie", cookie);
  }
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
  const legacySources = new Map<string, Promise<Source | undefined>>();

  const routing = { deployment, appPrefix, authRoutes, legacySources };
  let pendingManifests = 0;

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

  function gatewayTarget(
    origin: string,
    gateway: NonNullable<ProxyRoute["gateway"]>,
  ) {
    const prefix = gateway.source === "default" ? "" : deployment;
    return `${origin}${prefix}${gateway.logicalMount}`;
  }

  function publicResourceMount(context: ProxyRoute, target?: string) {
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
    let target = gateway ? gatewayTarget(origin, gateway) : undefined;
    let response = await manifestResponse(context, target);
    if (response.status === 404 && !gateway?.source) {
      const cookies = response.headers.getSetCookie();
      await response.body?.cancel();
      target = `${origin}${gateway?.logicalMount ?? withoutDeployment(mount, deployment)}`;
      response = await manifestResponse(context, target);
      // A 404 may expire a session cookie; keep its headers only on this caller's response.
      prependCookies(response, cookies);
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
      if (legacySources.size >= maxLegacySources) {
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
    if (pendingManifests >= maxPendingManifests) {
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

  async function resolveResourceSource(
    route: ProxyRoute,
  ): Promise<Source | undefined> {
    const { gateway, origin, mount, authTarget } = route;
    if (gateway?.source) {
      return createSource(mount, gatewayTarget(origin, gateway));
    }
    const legacy = gateway
      ? undefined
      : await legacySources.get(origin + mount);
    return authTarget ? createSource(mount, authTarget) : legacy;
  }

  async function probeManifest(
    route: ProxyRoute,
    request: Request,
    next: ServerRequestHandler,
  ): Promise<Response | { source: Source; cookies: string[] }> {
    const { origin, mount, publicMount, gateway, isManifest } = route;
    const { source, response } = await getManifest({
      ...route,
      request,
      next,
      signal: AbortSignal.any([
        shutdown.signal,
        AbortSignal.timeout(manifestTimeoutMs),
      ]),
    });
    const isAuthResponse = [301, 302, 303, 307, 308, 401, 403].includes(
      response.status,
    );
    if (isAuthResponse && source.target) {
      const routeCookie = authRoutes.remember({
        origin,
        mount: gateway?.mount ?? mount,
        publicMount,
        target: source.target,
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
    if (isManifest && request.method === "HEAD") {
      await response.body?.cancel();
      return new Response(null, {
        status: response.status,
        headers: response.headers,
      });
    }
    // Login/logout may precede the first authorized manifest. Probe only
    // the manifest; send the actual API request exactly once to that source.
    if (isManifest || (response.status !== 200 && !isAuthResponse)) {
      return response;
    }

    const cookies = response.headers.getSetCookie();
    await response.body?.cancel();
    return { source, cookies };
  }

  return {
    async handle(
      request: Request,
      next: ServerRequestHandler,
      server?: BackendProxyServer | null,
    ): Promise<Response | null | undefined> {
      const route = resolveProxyRoute(request, routing);
      if (!route) {
        return next(request);
      }
      if (route instanceof Response) {
        return route;
      }
      if (shutdown.signal.aborted) {
        return new Response("Feature-прокси остановлен", { status: 503 });
      }
      server?.timeout(request, 0);
      const { isManifest, gateway, mount, headers, publicMount } = route;
      if (isManifest && request.method === "HEAD" && !gateway) {
        return next(request);
      }

      try {
        let source = isManifest
          ? undefined
          : await resolveResourceSource(route);
        let probeCookies: string[] = [];
        if (isManifest || (gateway && !source)) {
          const probe = await probeManifest(route, request, next);
          if (probe instanceof Response) {
            return probe;
          }
          source = probe.source;
          probeCookies = probe.cookies;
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
          publicResourceMount(route, source.target),
          publicMount,
        );

        prependCookies(outgoing, probeCookies);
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
