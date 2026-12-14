/** Preserve legacy MF identities so mixed builds share the same snapshots. */
export function federationContainerName(name: string): string {
  const containerName = name.slice(1).replace(/[/-]/g, "_");

  // Numeric scopes are valid Chef names, but script externals need a JS identifier.
  return /^\d/.test(containerName) ? `_${containerName}` : containerName;
}

const appProxyRoot = "/__chef/apps/";
const resourceProxyRoot = "/__chef/remotes/";

export function remoteProxyPaths(segment: string, withServer: boolean) {
  if (!withServer) {
    return { assets: `${resourceProxyRoot}${segment}/` };
  }

  const base = `${appProxyRoot}${segment}/`;
  return { assets: `${base}assets/`, server: `${base}server/` };
}

/** Entry URLs are relative to the owning application, before any mount prefix. */
export function isRemoteProxyEntry(entry: string): boolean {
  return entry.startsWith(appProxyRoot) || entry.startsWith(resourceProxyRoot);
}

/** A nested dev manifest can already include the owning application's basePath. */
export function isRemoteProxyManifest(pathname: string): boolean {
  return /\/__chef\/(?:apps\/[^/]+\/assets|remotes\/[^/]+)\/[^/]+\.json$/.test(
    pathname,
  );
}

export function isReadOnlyRemotePath(pathname: string): boolean {
  return /\/__chef\/remotes\/[^/]+\//.test(pathname);
}

/** Only the innermost application changes mount when addressing its server. */
export function remoteServerPath(pathname: string): string {
  return pathname.replace(/(\/__chef\/apps\/[^/]+\/)assets\/$/, "$1server/");
}
