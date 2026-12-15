import { ChefError, definePlugin } from "@micro-chef/core";

export function createEnvTypesPlugin() {
  return definePlugin({
    id: "chef:env-types",
    apiVersion: 1,

    setup(api) {
      api.hooks.register("beforeCommand", async ({ command, root }) => {
        if (command !== "build" && command !== "dev") {
          return;
        }

        const { generateEnvTypes } = await import("./generate");
        try {
          await generateEnvTypes(root);
        } catch (cause) {
          if (cause instanceof ChefError) {
            throw cause;
          }

          throw new ChefError("Не удалось обновить декларации типов в src", 1, {
            cause,
          });
        }
      });
    },
  });
}
