import { normalizeDeploymentPrefix } from "@micro-chef/runtime/internal";

export const featureProxyPath = "/__chef/feature-proxy/";
export const manifestFilename = "/mf-manifest.json";
export const gatewayHopHeader = "x-chef-feature-gateway";
export type GatewaySource = "feature" | "default";
const sourcePath = "/__chef_source/";

export function sourceMount(mount: string, source: GatewaySource): string {
  return `${mount}${sourcePath}${source}`;
}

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
  const mount = pathname.slice(0, mountEnd);
  let resource = pathname.slice(mountEnd);
  let resourceMount = mount;
  let source: GatewaySource | undefined;
  if (resource === "/__chef_source" || resource.startsWith(sourcePath)) {
    const end = resource.indexOf("/", sourcePath.length);
    const selected = resource.slice(sourcePath.length, end);
    if (end === -1 || (selected !== "feature" && selected !== "default")) {
      throw new Error("Некорректный источник микрофронта");
    }
    source = selected;
    resourceMount = sourceMount(mount, source);
    resource = resource.slice(end);
  }
  return {
    logicalMount,
    mount,
    resourceMount,
    resource,
    source,
  };
}
