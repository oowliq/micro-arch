import type { pluginModuleFederation } from "@module-federation/rsbuild-plugin";

type NativeOptions = Parameters<typeof pluginModuleFederation>[0];

export type FederationRemote = string | { name: string; entry: string };

export interface FederationOptions {
  exposes?: Record<string, string>;
  remotes?: readonly FederationRemote[];
  shared?: NativeOptions["shared"];
}
