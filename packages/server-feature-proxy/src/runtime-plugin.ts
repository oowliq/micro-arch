import type { ModuleFederationRuntimePlugin } from "@module-federation/runtime-core";
import { normalizeDeploymentPrefix } from "@micro-chef/runtime/internal";
import { encodeMount, manifestFilename } from "./paths";

export const runtimePluginName = "chef:feature-entry-proxy";

export function createFeatureRuntimePlugin(
  proxyBase: string,
  deployment: string,
): ModuleFederationRuntimePlugin {
  const origin = new URL(proxyBase).origin;

  function proxyEntry(entry: string): string {
    const url = new URL(entry, origin);
    if (
      url.origin !== origin ||
      url.pathname.split("/").includes("__chef") ||
      !url.pathname.endsWith(manifestFilename)
    ) {
      return entry;
    }
    let mount = url.pathname.slice(0, -manifestFilename.length);
    if (mount.startsWith(`${deployment}/`)) {
      mount = mount.slice(deployment.length);
    }
    if (!mount || normalizeDeploymentPrefix(mount) !== mount) {
      return entry;
    }
    return `${proxyBase}${encodeMount(mount)}${manifestFilename}${url.search}`;
  }

  return {
    name: runtimePluginName,
    beforeRegisterRemote(args) {
      if ("entry" in args.remote) {
        args.remote.entry = proxyEntry(args.remote.entry);
      }
      return args;
    },
    loadRemoteSnapshot(args) {
      // Snapshot dependencies also drive preloading before a child's own runtime exists.
      for (const remote of Object.values(
        args.remoteSnapshot.remotesInfo ?? {},
      )) {
        remote.matchedVersion = proxyEntry(remote.matchedVersion);
      }
      return args;
    },
  };
}
