export { loadRuntimeConfig, type RuntimeConfig } from "./config";

import {
  deploymentMetaName,
  normalizeDeploymentPrefix,
  prefixDeploymentPath,
} from "./paths";

// Shared across separately bundled remotes without requiring federation.shared.
const deploymentPrefixKey = Symbol.for("@micro-chef/runtime/deployment-prefix");
const runtimeGlobal: typeof globalThis & {
  readonly [deploymentPrefixKey]?: string;
} = globalThis;

/** Resolve a root-relative logical URL in the deployment of the current page. */
export function deploymentPath(path: string): string {
  let deploymentPrefix = runtimeGlobal[deploymentPrefixKey];

  if (deploymentPrefix === undefined) {
    const meta =
      typeof document === "undefined"
        ? null
        : document.querySelector<HTMLMetaElement>(
            `meta[name="${deploymentMetaName}"]`,
          );

    if (!meta?.hasAttribute("content")) {
      throw new Error(
        "Не задан контекст стенда Micro Chef: требуется meta chef-deployment-prefix в HTML главного приложения",
      );
    }

    deploymentPrefix = normalizeDeploymentPrefix(meta.content);
    Object.defineProperty(runtimeGlobal, deploymentPrefixKey, {
      value: deploymentPrefix,
    });
  }

  return prefixDeploymentPath(deploymentPrefix, path);
}
