import {
  helpers,
  registerGlobalPlugins,
  type ModuleFederationRuntimePlugin,
} from "@module-federation/runtime-core";
import { deploymentPath } from "@micro-chef/runtime";
import { appResourceUrl } from "@micro-chef/runtime/internal";
import { featureProxyPath } from "./paths";
import {
  createFeatureRuntimePlugin,
  runtimePluginName,
} from "./runtime-plugin";

export default function featureProxyRuntimePlugin(): ModuleFederationRuntimePlugin {
  if (typeof document === "undefined") {
    return { name: runtimePluginName };
  }
  const deployment = deploymentPath("/").slice(0, -1);
  if (!deployment) {
    return { name: runtimePluginName };
  }
  // A second compiled copy must keep using the original entry point's server.
  const existing = helpers.global
    .getGlobalHostPlugins()
    .find((plugin) => plugin.name === runtimePluginName);
  if (existing) {
    return existing;
  }
  const plugin = createFeatureRuntimePlugin(
    appResourceUrl(featureProxyPath),
    deployment,
  );
  registerGlobalPlugins([plugin]);
  return plugin;
}
