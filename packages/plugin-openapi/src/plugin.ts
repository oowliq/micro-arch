import {
  ChefError,
  definePlugin,
  typeGenerationPoint,
  traceSkip,
  type CommandContext,
} from "@micro-chef/core";
import type { OpenApiOptions } from "./config";

export function createOpenApiPlugin(options: OpenApiOptions) {
  if (
    typeof options?.schema !== "function" ||
    (typeof options.outputDir !== "function" &&
      (typeof options.outputDir !== "string" || !options.outputDir.trim()))
  ) {
    throw new ChefError("OpenAPI: задайте schema callback и outputDir");
  }

  return definePlugin({
    id: "chef:openapi",
    apiVersion: 1,
    setup(api) {
      const generate = async (context: CommandContext) => {
        const { generateOpenApi } = await import("./generate");
        await generateOpenApi(options, context);
      };

      api.extensions.contribute(typeGenerationPoint("openapi"), (_, context) =>
        generate(context),
      );
      api.commands.register({
        name: "openapi",
        description: "Сгенерировать API-клиенты, типы и моки из схем бэкендов",
        options: {},
        load: async () => ({ run: generate }),
      });

      api.hooks.register("beforeCommand", async (context) => {
        if (context.command === "dev" || context.command === "build") {
          await generate(context);
        } else {
          traceSkip(
            context.logger,
            "chef:openapi · beforeCommand",
            "только для build и dev",
          );
        }
      });
    },
  });
}
