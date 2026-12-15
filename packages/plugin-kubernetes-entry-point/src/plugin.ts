import { rm } from "node:fs/promises";
import { join } from "node:path";
import { ChefError, definePlugin, traceSkip } from "@micro-chef/core";
import { rsbuildPluginId, type BuildConfig } from "@micro-chef/plugin-rsbuild";

export function createKubernetesEntryPointPlugin() {
  return definePlugin({
    id: "chef:kubernetes-entry-point",
    apiVersion: 1,
    requires: [rsbuildPluginId],

    setup(api) {
      api.hooks.register("afterCommand", async (context) => {
        const stage = "chef:kubernetes-entry-point";
        if (
          context.command !== "build" ||
          context.mode !== "prod" ||
          !("target" in context) ||
          context.target !== "kubernetes"
        ) {
          traceSkip(
            context.logger,
            stage,
            "требуется build --mode prod --target kubernetes",
          );
          return;
        }

        const { attributes, output } = context.config as BuildConfig;
        if (attributes?.["save-k8s-prod-entry-point"] === "true") {
          traceSkip(context.logger, stage, "включён save-k8s-prod-entry-point");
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

        if (context.logger.debugEnabled) {
          context.logger.debug?.(`${stage} · index.html исключён из сборки`);
        }
      });
    },
  });
}
