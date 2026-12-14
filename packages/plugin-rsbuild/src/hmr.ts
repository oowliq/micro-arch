import {
  normalizeDeploymentPrefix,
  prefixDeploymentPath,
} from "@micro-chef/runtime/internal";
import type { RsbuildConfig } from "./config";

export const defaultHmrPath = "/rsbuild-hmr";

function setClientPath(config: RsbuildConfig, path: string) {
  config.dev = {
    ...config.dev,
    client: { ...config.dev?.client, path },
  };
}

/** The provider listens on the internal path. Only the browser sees the ingress prefixes. */
export function configureHmr(config: RsbuildConfig, command: string) {
  const address = { externalPrefix: "", websocketPath: defaultHmrPath };
  if (command !== "dev") {
    return address;
  }
  const deployment = normalizeDeploymentPrefix(
    process.env.CHEF_DEPLOYMENT_PREFIX ?? "",
  );
  const app = normalizeDeploymentPrefix(process.env.CHEF_APP_PREFIX ?? "");
  address.externalPrefix = deployment + app;

  const base = (config.server?.base ?? "").replace(/\/+$/, "");
  setClientPath(config, config.dev?.client?.path ?? base + defaultHmrPath);
  config.server = { ...config.server, middlewareMode: true };
  config.plugins ??= [];
  config.plugins.push({
    name: "chef:hmr-address",
    setup(api) {
      api.modifyRsbuildConfig({
        order: "post",
        handler(finalConfig: RsbuildConfig) {
          address.websocketPath =
            finalConfig.dev?.client?.path ?? defaultHmrPath;
          setClientPath(
            finalConfig,
            prefixDeploymentPath(address.externalPrefix, address.websocketPath),
          );
        },
      });
    },
  });
  return address;
}
