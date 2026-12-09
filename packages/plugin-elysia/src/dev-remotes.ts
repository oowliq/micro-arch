import type { Logger } from "@micro-chef/core";
import {
  createRemoteManifestRegistry,
  createResourceProxyHandler,
  type ResourceProxy,
} from "@micro-chef/server";
import type { BackendUpgrade, BackendProxyServer } from "./backend-websocket";
import { createRemoteServerProxy } from "./remote-server-proxy";

export function createDevelopmentRemoteProxy(
  declared: readonly ResourceProxy[],
  logger: Logger,
  upgrade: BackendUpgrade,
  application: string,
  basePath: string,
) {
  const registry = createRemoteManifestRegistry(
    declared,
    application,
    basePath,
  );
  const resources = createResourceProxyHandler(
    registry.remotes,
    logger,
    discover,
    registry.isManifest,
  );
  let servers = createServerProxy("internal");
  let publicPaths = createServerProxy("public");

  function discover(manifest: unknown, remote: ResourceProxy) {
    const previousCount = registry.remotes.length;
    registry.discover(manifest, remote);
    if (previousCount !== registry.remotes.length) {
      servers = createServerProxy("internal");
      publicPaths = createServerProxy("public");
    }
  }

  function createServerProxy(mount: "internal" | "public") {
    const forward = createRemoteServerProxy(
      registry.remotes,
      logger,
      upgrade,
      mount,
    );
    const manifestRoutes: ResourceProxy[] = [];
    for (const remote of registry.remotes) {
      const path =
        mount === "public" ? remote.server?.publicPath : remote.server?.prefix;
      if (!path) {
        continue;
      }
      const prefix = `${path.replace(/\/$/, "")}/`;
      manifestRoutes.push({ ...remote, prefix });
    }
    manifestRoutes.sort(
      (left, right) => right.prefix.length - left.prefix.length,
    );
    const manifests = createResourceProxyHandler(
      manifestRoutes,
      logger,
      discover,
      registry.isManifest,
    );

    return (request: Request, server?: BackendProxyServer | null) => {
      if (request.method === "GET") {
        const { pathname } = new URL(request.url);
        const remote = manifestRoutes.find(({ prefix }) =>
          pathname.startsWith(prefix),
        );
        if (remote) {
          const target = new URL(".", remote.upstream);
          target.pathname += pathname.slice(remote.prefix.length);
          if (registry.isManifest(target)) {
            return manifests(request);
          }
        }
      }
      return forward(request, server);
    };
  }

  return {
    resources,
    servers: (request: Request, server?: BackendProxyServer | null) =>
      servers(request, server),
    publicPaths: (request: Request, server?: BackendProxyServer | null) =>
      publicPaths(request, server),
  };
}
