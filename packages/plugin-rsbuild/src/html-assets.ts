import { deploymentMetaName } from "@micro-chef/runtime/internal";
import type { RsbuildConfig } from "./config";

/** HTML needs an origin-relative prefix even when runtime chunks use their entry origin. */
export function configureHtmlAssets(config: RsbuildConfig, command: string) {
  const meta = config.html?.meta;

  config.html = {
    ...config.html,
    meta: [
      ...(Array.isArray(meta) ? meta : [meta ?? {}]),
      { [deploymentMetaName]: "" },
    ],
  };

  const assetPrefix =
    command === "dev" ? config.dev?.assetPrefix : config.output?.assetPrefix;

  if (assetPrefix !== "auto" || config.tools?.htmlPlugin === false) {
    return;
  }

  const publicPath = `${(config.server?.base ?? "").replace(/\/+$/, "")}/`;
  const custom = config.tools?.htmlPlugin;

  config.tools = {
    ...config.tools,
    htmlPlugin: [
      { publicPath },
      ...(typeof custom === "boolean" || custom === undefined
        ? []
        : Array.isArray(custom)
          ? custom
          : [custom]),
    ],
  };
}
