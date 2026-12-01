import type { FederationRemote } from "./config.js";

/** Script externals require a JS identifier; hex preserves every identity byte. */
export function federationContainerName(name: string): string {
  return `arch_${Buffer.from(name, "utf8").toString("hex")}`;
}

export function resolveFederationRemotes(
  remotes: readonly FederationRemote[] = [],
): Record<string, string> {
  return Object.fromEntries(
    remotes.map((remote) => {
      const name = typeof remote === "string" ? remote : remote.name;
      const entry =
        typeof remote === "string"
          ? `/${name.slice(1)}/mf-manifest.json`
          : remote.entry;
      return [name, `${federationContainerName(name)}@${entry}`];
    }),
  );
}
