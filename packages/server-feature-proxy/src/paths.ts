import { normalizeDeploymentPrefix } from "@micro-chef/runtime/internal";

export const featureProxyPath = "/__chef/feature-proxy/";
export const manifestFilename = "/mf-manifest.json";
export const gatewayHopHeader = "x-chef-feature-gateway";

/** Keep encoded slashes out of ingress paths; mounts contain only validated ASCII. */
export function encodeMount(mount: string): string {
  return btoa(mount)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export function readGatewayPath(pathname: string) {
  const start = pathname.indexOf(featureProxyPath);
  if (start === -1) {
    return undefined;
  }
  const mountEnd = pathname.indexOf("/", start + featureProxyPath.length);
  if (mountEnd === -1) {
    throw new Error("Отсутствует путь ресурса микрофронта");
  }
  const token = pathname.slice(start + featureProxyPath.length, mountEnd);
  const logicalMount = atob(token.replaceAll("-", "+").replaceAll("_", "/"));
  if (
    !logicalMount ||
    encodeMount(logicalMount) !== token ||
    normalizeDeploymentPrefix(logicalMount) !== logicalMount
  ) {
    throw new Error("Некорректный путь микрофронта");
  }
  return {
    logicalMount,
    mount: pathname.slice(0, mountEnd),
    resource: pathname.slice(mountEnd),
  };
}
