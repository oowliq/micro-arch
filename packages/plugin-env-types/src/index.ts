import {
  ChefError,
  definePlugin,
  traceSkip,
  type CommandContext,
  typeGenerationPoint,
} from "@micro-chef/core";

export function createEnvTypesPlugin() {
  return definePlugin({
    id: "chef:env-types",
    apiVersion: 1,

    setup(api) {
      api.extensions.contribute(typeGenerationPoint("env"), (_, context) =>
        generate(context),
      );
      api.hooks.register("beforeCommand", async (context) => {
        if (context.command === "build" || context.command === "dev") {
          await generate(context);
        } else {
          traceSkip(
            context.logger,
            "chef:env-types · beforeCommand",
            "только для build и dev",
          );
        }
      });
    },
  });
}

async function generate({ root, logger, config }: CommandContext) {
  const { generateEnvTypes } = await import("./generate");
  try {
    const { runtimeConfig } = config as {
      runtimeConfig?: Readonly<Record<string, string>>;
    };
    await generateEnvTypes(root, runtimeConfig, logger);
  } catch (cause) {
    if (cause instanceof ChefError) {
      throw cause;
    }

    throw new ChefError("Не удалось обновить декларации типов в src", 1, {
      cause,
    });
  }
}
