import { ChefError } from "@micro-chef/core";
import type { FederationOptions, FederationRemote } from "./config";
import type { ResourceProxy } from "@micro-chef/server";

/** Script externals require a JS identifier; hex preserves every identity byte. */
export function federationContainerName(name: string): string {
  return `chef_${Buffer.from(name, "utf8").toString("hex")}`;
}

function remotePathSegment(name: string): string {
  return name.slice(1).replace("/", "-");
}

export function resolveFederationRemote(remote: FederationRemote): {
  name: string;
  entry: string;
} {
  if (typeof remote === "string") {
    return {
      name: remote,
      entry: `/${remotePathSegment(remote)}/mf-manifest.json`,
    };
  }

  return remote;
}

export function resolveFederationRemotes(
  remotes: readonly FederationRemote[] = [],
): Record<string, string> {
  return Object.fromEntries(
    remotes.map((remote) => {
      const { name, entry } = resolveFederationRemote(remote);

      return [name, `${federationContainerName(name)}@${entry}`];
    }),
  );
}

export interface ProxiedRemote extends ResourceProxy {
  entry: string;
}

export function resolveProxiedRemotes(
  options: FederationOptions,
  command: "dev" | "build" = "build",
): ProxiedRemote[] {
  const prefixes = new Set<string>();
  const publicPaths = new Set<string>();

  return (options.remotes ?? []).map((remote) => {
    const { name, entry } = resolveFederationRemote(remote);

    if (entry.startsWith("/") && !options.devOrigin) {
      throw new ChefError(
        `Для прокси ${name} задайте federation.devOrigin или абсолютный entry`,
      );
    }

    const upstream = new URL(entry, options.devOrigin);
    const serverOptions =
      typeof remote === "string" ? undefined : remote.serverProxy;
    const serverProxyEnabled = command === "dev" || serverOptions !== undefined;
    const appPrefix = `/__chef/apps/${remotePathSegment(name)}/`;
    const prefix = serverProxyEnabled
      ? `${appPrefix}assets/`
      : `/__chef/remotes/${remotePathSegment(name)}/`;

    if (prefixes.has(prefix)) {
      throw new ChefError(
        `Remote ${name} использует уже занятый путь прокси ${prefix}`,
      );
    }

    prefixes.add(prefix);

    let publicPath: string | undefined;
    if (command === "dev") {
      publicPath =
        new URL(".", upstream).pathname.replace(/\/$/, "") ||
        `/${remotePathSegment(name)}`;
      if (publicPaths.has(publicPath)) {
        throw new ChefError(
          `Remote ${name} использует уже занятый публичный путь ${publicPath}`,
        );
      }
      publicPaths.add(publicPath);
    }

    const filename = upstream.pathname.slice(
      upstream.pathname.lastIndexOf("/") + 1,
    );

    return {
      name,
      upstream: upstream.href,
      prefix,
      ...(serverProxyEnabled
        ? {
            server: {
              prefix: `${appPrefix}server/`,
              ...(publicPath ? { publicPath } : {}),
              credentials: serverOptions?.credentials ?? command === "dev",
            },
          }
        : {}),
      entry: `${prefix}${filename}${upstream.search}`,
    };
  });
}
