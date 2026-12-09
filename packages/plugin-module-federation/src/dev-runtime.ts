import type { ModuleFederationRuntimePlugin } from "@module-federation/runtime-core";

export default function developmentSharingPlugin(): ModuleFederationRuntimePlugin {
  return {
    name: "chef:development-sharing",
    async beforeLoadShare(args) {
      const { origin, pkgName, shareInfo } = args;

      if (!Object.hasOwn(origin.options.shared, pkgName)) {
        // import:false has no local provider. Discover remote providers on demand.
        await Promise.all(
          (shareInfo?.scope ?? ["default"]).flatMap((scope) =>
            origin.initializeSharing(scope, { strategy: "version-first" }),
          ),
        );
      }

      return args;
    },
  };
}
