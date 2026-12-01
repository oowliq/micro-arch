import type { FederationRemote } from "./config";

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
