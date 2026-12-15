import {
  ChefError,
  typeGenerationPoint,
  traceSkip,
  type PluginAPI,
} from "@micro-chef/core";

// Типы exposes могут зависеть от деклараций и клиентов других генераторов.
const stages = ["env", "openapi", "css", "mf"];
const available = stages.join(", ");

export const typesDescription =
  "Обновить типы проекта и сгенерировать клиенты OpenAPI";

export function registerTypesCommand(api: PluginAPI) {
  api.commands.register({
    name: "types",
    description: typesDescription,
    options: {
      exclude: {
        type: "string",
        description: `Пропустить этапы через запятую (${available})`,
      },
    },
    load: async () => ({
      async run(context, { exclude }) {
        const excluded = exclude?.split(",").map((name) => name.trim()) ?? [];
        if (excluded.some((name) => !stages.includes(name))) {
          throw new ChefError(
            `Для --exclude укажите этапы через запятую (${available})`,
          );
        }

        for (const stage of stages) {
          const point = typeGenerationPoint(stage);
          if (excluded.includes(stage)) {
            traceSkip(context.logger, point.id, "указан в --exclude");
            continue;
          }

          context.signal.throwIfAborted();
          await api.extensions.apply(point, undefined, context);
        }
      },
    }),
  });
}
