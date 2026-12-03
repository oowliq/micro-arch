import { z } from "zod";
import { ChefError } from "@micro-chef/core";

export type RuntimeConfigBindings = Readonly<Record<string, string>>;

export interface RuntimeConfigSettings {
  readonly variables: RuntimeConfigBindings;
  readonly assets: readonly string[];
}

// Zod record parsing skips __proto__; reject reserved keys on the original input.
export const runtimeConfigSchema = z
  .unknown()
  .refine(
    (value) =>
      value === null ||
      typeof value !== "object" ||
      !Object.keys(value).some((key) =>
        ["__proto__", "constructor", "prototype"].includes(key),
      ),
    { error: "Используйте обычные имена публичных полей" },
  )
  .pipe(
    z.record(
      z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
      z
        .string()
        .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "Укажите имя переменной окружения"),
    ),
  );

export function normalizeRuntimeConfig(input: unknown): RuntimeConfigBindings {
  const parsed = runtimeConfigSchema.safeParse(input);

  if (!parsed.success) {
    throw new ChefError(
      "runtimeConfig: ожидалась карта публичных полей на имена переменных окружения",
    );
  }

  return Object.freeze(parsed.data);
}

/** Values are read only at server startup, never while producing build metadata. */
export function readRuntimeConfig(
  bindings: RuntimeConfigBindings,
): Readonly<Record<string, string>> {
  const values: Record<string, string> = {};

  for (const [key, variable] of Object.entries(
    normalizeRuntimeConfig(bindings),
  )) {
    const value = Object.hasOwn(process.env, variable)
      ? process.env[variable]
      : undefined;

    if (value === undefined) {
      throw new ChefError(
        `runtimeConfig.${key}: не задана переменная окружения ${variable}`,
      );
    }

    values[key] = value;
  }

  return Object.freeze(values);
}

/** A whole JS string literal, retained by the minifier inside JSON.parse. */
export const runtimeConfigPlaceholder = '"__CHEF_RUNTIME_CONFIG_V1__"';

export function serializeRuntimeConfig(
  values: Readonly<Record<string, string>>,
): string {
  return JSON.stringify(JSON.stringify(values))
    .replaceAll("<", "\\u003c")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

/** Accept minifier quote choices, but never silently overwrite an ordinary user literal. */
export function findRuntimeConfigSlot(
  source: string,
): { start: number; end: number } | undefined {
  const matches = [...source.matchAll(/(["'`])__CHEF_RUNTIME_CONFIG_V1__\1/g)];
  if (matches.length > 1) {
    throw new ChefError(
      "Обнаружен неоднозначный слот runtime-конфигурации: зарезервированный маркер встречается несколько раз",
    );
  }

  const match = matches[0];
  return match
    ? { start: match.index, end: match.index + match[0].length }
    : undefined;
}
