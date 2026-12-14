import { requestOrigin, withoutDeployment } from "./address";
import { authRouteCookie, type createAuthRoutes } from "./auth-routes";
import { upstreamHeaders } from "./headers";
import { gatewayHopHeader, manifestFilename, readGatewayPath } from "./paths";

const legacyHopHeader = "x-chef-feature-proxy";
// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject encoded path separators and control characters.
const invalidSegment = /[%\\/\u0000-\u001f\u007f]/;

interface RoutingContext {
  deployment: string;
  appPrefix: string;
  authRoutes: ReturnType<typeof createAuthRoutes>;
  legacySources: ReadonlyMap<string, unknown>;
}

export interface ProxyRoute {
  origin: string;
  mount: string;
  publicMount: string;
  headers: Headers;
  isManifest: boolean;
  gateway?: ReturnType<typeof readGatewayPath>;
  authTarget?: string;
}

function legacyMount(
  pathname: string,
  origin: string,
  sources: RoutingContext["legacySources"],
) {
  let mount = pathname;
  while (mount && !sources.has(origin + mount)) {
    mount = mount.slice(0, mount.lastIndexOf("/"));
  }
  return mount;
}

function validPath(path: string) {
  try {
    for (const segment of path.split("/")) {
      const decoded = decodeURIComponent(segment);
      if (decoded === "." || decoded === ".." || invalidSegment.test(decoded)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/** No matching route delegates to the original application, including gateway hops. */
export function resolveProxyRoute(
  request: Request,
  { deployment, appPrefix, authRoutes, legacySources }: RoutingContext,
): ProxyRoute | Response | undefined {
  if (!deployment) {
    return;
  }
  const { pathname } = new URL(request.url);
  let gateway: ReturnType<typeof readGatewayPath>;
  try {
    gateway = readGatewayPath(pathname);
  } catch {
    return new Response("Некорректный путь микрофронта", { status: 400 });
  }
  const isManifest =
    (gateway
      ? gateway.resource === manifestFilename
      : pathname.endsWith(manifestFilename)) &&
    withoutDeployment(pathname, deployment) !== manifestFilename &&
    ["GET", "HEAD"].includes(request.method);
  if (!gateway) {
    if (
      request.headers.has(gatewayHopHeader) ||
      pathname.split("/").includes("__chef")
    ) {
      return;
    }
    if (
      !isManifest &&
      !legacySources.size &&
      !new Bun.CookieMap(request.headers.get("cookie") ?? "").get(
        authRouteCookie,
      )
    ) {
      return;
    }
  }
  let origin: string;
  try {
    origin = requestOrigin(request);
  } catch {
    return new Response("Некорректный внешний адрес запроса", { status: 400 });
  }

  const authRoute = authRoutes.resolve(request, origin);
  let mount: string;
  if (gateway) {
    mount = gateway.resourceMount;
  } else if (isManifest) {
    mount = pathname.slice(0, -manifestFilename.length);
  } else {
    mount = authRoute?.mount ?? legacyMount(pathname, origin, legacySources);
    if (!mount) {
      return;
    }
  }

  if (!validPath(gateway?.resource ?? pathname)) {
    return new Response("Некорректный путь микрофронта", { status: 400 });
  }
  if (
    request.headers.has(legacyHopHeader) ||
    request.headers.has(gatewayHopHeader)
  ) {
    return new Response("Обнаружен цикл feature-прокси", { status: 508 });
  }
  const logicalMount = gateway?.mount ?? mount;
  const publicMount = logicalMount.startsWith(`${deployment}/`)
    ? logicalMount
    : `${deployment}${gateway ? appPrefix : ""}${logicalMount}`;
  return {
    origin,
    mount,
    publicMount,
    gateway,
    isManifest,
    authTarget: authRoute?.target,
    headers: upstreamHeaders(
      request,
      gateway ? gatewayHopHeader : legacyHopHeader,
    ),
  };
}
