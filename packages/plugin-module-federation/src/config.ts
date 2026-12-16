import type { RemoteConnection } from "@micro-chef/server";
import type { pluginModuleFederation } from "@module-federation/rsbuild-plugin";

type NativeOptions = Parameters<typeof pluginModuleFederation>[0];

export type FederationRemote =
  | string
  | {
      name: string;
      /** Defaults to /scope-name/mf-manifest.json, as for string remotes. */
      entry?: string;
      /** Enables appUrl in proxy builds. Credentials default to true in dev/preview and false in standalone. */
      serverProxy?: RemoteConnection["serverProxy"];
      attributes?: Readonly<Record<string, string>>;
    };

export interface FederationOptions {
  /** Upstream origin for root-relative remote entries during development and build --proxy-remotes. */
  devOrigin?: string;
  /** Origin used only to download types for root-relative remote entries. */
  typesOrigin?: string;
  exposes?: Record<string, string>;
  remotes?: readonly FederationRemote[];
  shared?: NativeOptions["shared"];
  /** Runtime plugin modules resolved from the project root, after Chef's built-in plugins. */
  runtimePlugins?: NativeOptions["runtimePlugins"];
}
