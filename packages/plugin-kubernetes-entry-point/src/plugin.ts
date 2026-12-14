import { rm } from "node:fs/promises";
import { join } from "node:path";
import { ChefError, definePlugin } from "@micro-chef/core";
import { rsbuildPluginId, type BuildConfig } from "@micro-chef/plugin-rsbuild";

export function createKubernetesEntryPointPlugin() {
  return definePlugin({
    id: "chef:kubernetes-entry-point",
    apiVersion: 1,
    requires: [rsbuildPluginId],

    setup(api) {
      api.hooks.register("afterCommand", async (context) => {
        if (
          context.command !== "build" ||
          context.mode !== "prod" ||
          !("target" in context) ||
          context.target !== "kubernetes"
        ) {
          return;
        }

        const { attributes, output } = context.config as BuildConfig;
        if (attributes?.["save-k8s-prod-entry-point"] === "true") {
          return;
        }

        try {
          await rm(join(output.dir, "index.html"), { force: true });
        } catch (cause) {
          throw new ChefError(
            "Не удалось удалить index.html из каталога сборки",
            1,
            { cause },
          );
        }
      });
    },
  });
}
