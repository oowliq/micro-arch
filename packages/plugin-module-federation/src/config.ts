import type { pluginModuleFederation } from "@module-federation/rsbuild-plugin";
type NativeOptions = Parameters<typeof pluginModuleFederation>[0];
export interface FederationOptions {
  exposes?: Record<string, string>;
  remotes?: Record<string, string>;
  shared?: NativeOptions["shared"];
}
