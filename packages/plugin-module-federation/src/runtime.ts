import { deploymentPath } from "@micro-chef/runtime";
import {
  appResourceUrl,
  isRemoteProxyEntry,
} from "@micro-chef/runtime/internal";
import type { ModuleFederationRuntimePlugin } from "@module-federation/runtime-core";

export default function deploymentRuntimePlugin(): ModuleFederationRuntimePlugin {
  return {
    name: "chef:deployment",
    beforeRegisterRemote(args) {
      const { remote } = args;

      if (
        "entry" in remote &&
        remote.entry.startsWith("/") &&
        !remote.entry.startsWith("//")
      ) {
        remote.entry = isRemoteProxyEntry(remote.entry)
          ? appResourceUrl(remote.entry)
          : deploymentPath(remote.entry);
      }

      return args;
    },
  };
}
