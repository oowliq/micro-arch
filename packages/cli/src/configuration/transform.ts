import { ChefError } from "@micro-chef/core";
import { createDefaultPreset } from "../preset";
import { createConfigDefaults } from "./schema";
import { validateConfigInput, validateConfigValues } from "./validation";
import type {
  ChefConfigValues,
  ChefConfigTransformContext,
  ChefPreset,
} from "./types";

/** Only explicitly known sections use this one-level merge; values are never merged recursively. */
function mergeFields<T extends object>(
  previous: T | undefined,
  next: T | undefined,
): Partial<T> {
  const merged: Partial<T> = { ...previous };

  for (const key of Object.keys(next ?? {}) as (keyof T)[]) {
    const value = next?.[key];

    if (value !== undefined) {
      merged[key] = value;
    }
  }

  return merged;
}

function mergeFragment(
  previous: ChefConfigValues,
  next: ChefPreset,
): ChefConfigValues {
  const { configTransformers: _transformers, ...values } = next;
  let federation = previous.federation;

  if (next.federation === false) {
    federation = false;
  } else if (next.federation !== undefined) {
    federation = mergeFields(
      previous.federation === false ? undefined : previous.federation,
      next.federation,
    );
  }

  return {
    ...mergeFields(previous, values),
    app: mergeFields(previous.app, next.app),
    server: mergeFields(previous.server, next.server),
    output: mergeFields(previous.output, next.output),
    rsbuild: mergeFields(previous.rsbuild, next.rsbuild),
    federation,
    plugins: [...(previous.plugins ?? []), ...(next.plugins ?? [])],
  };
}

export async function prepareChefConfig(
  input: unknown,
  context: ChefConfigTransformContext,
): Promise<ChefConfigValues> {
  validateConfigInput(input);

  const { presets = [createDefaultPreset()], ...project } = input;
  const fragments = [...presets, project];
  let config: ChefConfigValues = createConfigDefaults();

  for (const fragment of fragments) {
    config = mergeFragment(config, fragment);
  }

  const transformers = fragments.flatMap(
    (fragment) => fragment.configTransformers ?? [],
  );
  const transformContext = Object.freeze({ ...context });

  for (const [index, transform] of transformers.entries()) {
    context.signal.throwIfAborted();

    try {
      config = await transform(config, transformContext);
    } catch {
      context.signal.throwIfAborted();
      throw new ChefError(
        `Ошибка преобразования конфигурации ${index + 1}${transform.name ? ` (${transform.name})` : ""}`,
        2,
      );
    }

    context.signal.throwIfAborted();
    validateConfigValues(config);
  }

  context.signal.throwIfAborted();

  return config;
}
