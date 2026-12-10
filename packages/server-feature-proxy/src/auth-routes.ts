import { normalizeDeploymentPrefix } from "@micro-chef/runtime/internal";
import { withoutDeployment } from "./address";
import { readGatewayPath, manifestFilename } from "./paths";

export const authRouteCookie = "__chef_feature_route";
const lifetimeSeconds = 30 * 60;

interface AuthRoute {
  origin: string;
  mount: string;
  publicMount: string;
  target: string;
}

/** A routing hint, never an authorization grant: upstream still checks every request. */
export function createAuthRoutes(deployment: string, appPrefix: string) {
  function targets(origin: string, mount: string) {
    const gateway = readGatewayPath(`${mount}${manifestFilename}`);
    if (gateway) {
      if (gateway.mount !== mount) {
        throw new Error("Некорректный mount микрофронта");
      }
      normalizeDeploymentPrefix(mount.slice(0, mount.indexOf("/__chef/")));
    } else {
      normalizeDeploymentPrefix(mount);
    }
    const logicalMount =
      gateway?.logicalMount ?? withoutDeployment(mount, deployment);
    if (!logicalMount) {
      throw new Error("Отсутствует путь микрофронта");
    }
    return {
      default: `${origin}${logicalMount}`,
      feature: gateway ? `${origin}${deployment}${logicalMount}` : undefined,
      publicMount: mount.startsWith(`${deployment}/`)
        ? mount
        : `${deployment}${gateway ? appPrefix : ""}${mount}`,
    };
  }

  function resolve(request: Request, origin: string): AuthRoute | undefined {
    const token = new Bun.CookieMap(request.headers.get("cookie") ?? "").get(
      authRouteCookie,
    );
    if (!token || token.length > 4096) {
      return undefined;
    }
    try {
      const hint: unknown = JSON.parse(
        Buffer.from(token, "base64url").toString(),
      );
      if (!Array.isArray(hint) || hint.length !== 5) {
        return undefined;
      }
      const [authority, prefix, mount, choice, expires]: unknown[] = hint;
      const now = Date.now();
      if (
        authority !== origin ||
        prefix !== deployment ||
        typeof mount !== "string" ||
        (choice !== "feature" && choice !== "default") ||
        typeof expires !== "number" ||
        expires <= now
      ) {
        return undefined;
      }
      const path = new URL(request.url).pathname;
      if (path !== mount && !path.startsWith(`${mount}/`)) {
        return undefined;
      }
      const gateway = readGatewayPath(path);
      if (gateway && gateway.mount !== mount) {
        return undefined;
      }
      // Never accept a URL from a cookie. Reconstruct one of the two allowed
      // same-origin sources from the validated mount, even for a forged hint.
      const allowed = targets(origin, mount);
      const target = allowed[choice];
      return target
        ? { origin, mount, publicMount: allowed.publicMount, target }
        : undefined;
    } catch {
      return undefined;
    }
  }

  function cookie(value: string, route: AuthRoute, maxAge: number) {
    const secure = route.origin.startsWith("https:");
    return new Bun.Cookie(authRouteCookie, value, {
      path: route.publicMount,
      httpOnly: true,
      secure,
      sameSite: secure ? "none" : "lax",
      maxAge,
    }).serialize();
  }

  return {
    resolve,
    remember(route: AuthRoute): string {
      const allowed = targets(route.origin, route.mount);
      const choice = route.target === allowed.feature ? "feature" : "default";
      const value = Buffer.from(
        JSON.stringify([
          route.origin,
          deployment,
          route.mount,
          choice,
          Date.now() + lifetimeSeconds * 1000,
        ]),
      ).toString("base64url");
      return cookie(value, route, lifetimeSeconds);
    },
    forget(request: Request, origin: string): string | undefined {
      const route = resolve(request, origin);
      return route ? cookie("", route, 0) : undefined;
    },
  };
}
