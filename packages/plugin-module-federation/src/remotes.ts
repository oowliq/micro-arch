import { ChefError } from "@micro-chef/core";
import type { FederationOptions, FederationRemote } from "./config";

/** Script externals require a JS identifier; hex preserves every identity byte. */
export function federationContainerName(name: string): string {
  return `chef_${Buffer.from(name, "utf8").toString("hex")}`;
}

export function resolveFederationRemote(remote: FederationRemote): {
  name: string;
  entry: string;
} {
  if (typeof remote === "string") {
    return { name: remote, entry: `/${remote.slice(1)}/mf-manifest.json` };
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

export interface DevelopmentRemote {
  name: string;
  entry: string;
  upstream: URL;
  prefix: string;
}

export function resolveDevelopmentRemotes(
  options: FederationOptions,
): DevelopmentRemote[] {
  return (options.remotes ?? []).map((remote) => {
    const { name, entry } = resolveFederationRemote(remote);

    if (entry.startsWith("/") && !options.devOrigin) {
      throw new ChefError(
        `Для разработки ${name} задайте federation.devOrigin или абсолютный entry`,
      );
    }

    const upstream = new URL(entry, options.devOrigin);
    const prefix = `/__chef/remotes/${name.slice(1)}/`;
    const filename = upstream.pathname.slice(
      upstream.pathname.lastIndexOf("/") + 1,
    );

    return {
      name,
      upstream,
      prefix,
      entry: `${prefix}${filename}${upstream.search}`,
    };
  });
}
