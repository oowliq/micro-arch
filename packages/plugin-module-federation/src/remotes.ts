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
): ProxiedRemote[] {
  const prefixes = new Set<string>();

  return (options.remotes ?? []).map((remote) => {
    const { name, entry } = resolveFederationRemote(remote);

    if (entry.startsWith("/") && !options.devOrigin) {
      throw new ChefError(
        `Для прокси ${name} задайте federation.devOrigin или абсолютный entry`,
      );
    }

    const upstream = new URL(entry, options.devOrigin);
    const serverProxy =
      typeof remote === "string" ? undefined : remote.serverProxy;
    const appPrefix = `/__chef/apps/${remotePathSegment(name)}/`;
    const prefix = serverProxy
      ? `${appPrefix}assets/`
      : `/__chef/remotes/${remotePathSegment(name)}/`;

    if (prefixes.has(prefix)) {
      throw new ChefError(
        `Remote ${name} использует уже занятый путь прокси ${prefix}`,
      );
    }

    prefixes.add(prefix);

    const filename = upstream.pathname.slice(
      upstream.pathname.lastIndexOf("/") + 1,
    );

    return {
      name,
      upstream: upstream.href,
      prefix,
      ...(serverProxy
        ? {
            server: {
              prefix: `${appPrefix}server/`,
              credentials: serverProxy.credentials ?? false,
            },
          }
        : {}),
      entry: `${prefix}${filename}${upstream.search}`,
    };
  });
}
