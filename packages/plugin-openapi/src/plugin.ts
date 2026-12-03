import { ChefError, definePlugin } from "@micro-chef/core";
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
      api.commands.register({
        name: "openapi",
        description: "Сгенерировать API-клиенты, типы и моки из схем бэкендов",
        options: {},
        load: async () => {
          const { generateOpenApi } = await import("./generate");

          return { run: (context) => generateOpenApi(options, context) };
        },
      });

      api.hooks.register("beforeCommand", async (context) => {
        if (context.command === "dev" || context.command === "build") {
          const { generateOpenApi } = await import("./generate");

          await generateOpenApi(options, context);
        }
      });
    },
  });
}
