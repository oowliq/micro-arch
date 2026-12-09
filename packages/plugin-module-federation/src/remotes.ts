import { ChefError } from "@micro-chef/core";
import type { FederationOptions, FederationRemote } from "./config";
import type { ResourceProxy } from "@micro-chef/server";

/** Preserve legacy MF identities so mixed builds share the same snapshots. */
export function federationContainerName(name: string): string {
  const containerName = name.slice(1).replace(/[/-]/g, "_");

  // Numeric scopes are valid Chef names, but script externals need a JS identifier.
  return /^\d/.test(containerName) ? `_${containerName}` : containerName;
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

export function resolveFederationContainers(
  applicationName: string,
  remotes: readonly FederationRemote[] = [],
): { name: string; remotes: Record<string, string> } {
  const applicationContainer = federationContainerName(applicationName);
  const containerOwners = new Map([[applicationContainer, applicationName]]);
  const resolvedRemotes = Object.fromEntries(
    remotes.map((remote) => {
      const { name, entry } = resolveFederationRemote(remote);
      const containerName = federationContainerName(name);
      const owner = containerOwners.get(containerName);

      if (owner && owner !== name) {
        throw new ChefError(
          `Микрофронты ${owner} и ${name} используют одинаковое имя контейнера ${containerName}. Измените scope или name одного из приложений.`,
        );
      }

      containerOwners.set(containerName, name);

      return [name, `${containerName}@${entry}`];
    }),
  );

  return { name: applicationContainer, remotes: resolvedRemotes };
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
