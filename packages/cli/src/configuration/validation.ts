import { ChefError } from "@micro-chef/core";
import { z } from "zod";
import {
  chefConfigSchema,
  chefConfigInputSchema,
  chefConfigValuesSchema,
  chefPresetSchema,
} from "./schema";
import type { ChefConfig, ChefConfigValues } from "./types";

function formatIssue(
  issue: z.core.$ZodIssue,
  parentPath: PropertyKey[] = [],
): string {
  const path = [...parentPath, ...issue.path];

  if (
    issue.code === "unrecognized_keys" &&
    path.at(-1) === "server" &&
    issue.keys.includes("configure")
  ) {
    return `  ${path.map(String).join(".")}.configure: перенесите обработчики в chef.server.ts`;
  }

  if (issue.code === "invalid_union") {
    return issue.errors
      .flat()
      .map((child) => formatIssue(child, path))
      .join("\n");
  }

  const fieldPath = path.length > 0 ? path.map(String).join(".") : "config";

  return `  ${fieldPath}: ${issue.message}`;
}

export function parseConfig(value: unknown): z.output<typeof chefConfigSchema> {
  const result = chefConfigSchema.safeParse(value, {
    error: z.locales.ru().localeError,
  });

  if (!result.success) {
    throw configurationError(result.error.issues);
  }

  return result.data;
}

export function validateConfig(value: unknown): asserts value is ChefConfig {
  parseConfig(value);
}

/** Validate stable values before setup; command flags may replace addresses and output.dir. */
export function validatePreparedConfig(value: ChefConfigValues): void {
  parseConfig({
    ...value,
    dev: undefined,
    server: { ...value.server, host: undefined, port: undefined },
    output: { ...value.output, dir: undefined },
  });
}

export function validateConfigInput(
  value: unknown,
): asserts value is ChefConfig {
  const result = chefConfigInputSchema.safeParse(value, {
    error: z.locales.ru().localeError,
  });

  if (!result.success) {
    throw configurationError(result.error.issues);
  }

  let preset = result.data.preset;
  const visited = new Set<unknown>();
  const path = ["preset"];

  while (preset !== undefined) {
    if (
      typeof preset !== "object" ||
      preset === null ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(preset))
    ) {
      throw new ChefError(`${path.join(".")}: ожидался обычный объект пресета`);
    }

    if (visited.has(preset)) {
      throw new ChefError(`Цикл наследования пресетов в ${path.join(".")}`);
    }

    visited.add(preset);
    const validatedPreset = chefPresetSchema.safeParse(preset, {
      error: z.locales.ru().localeError,
    });

    if (!validatedPreset.success) {
      throw configurationError(validatedPreset.error.issues, path);
    }

    preset = validatedPreset.data.extends;
    path.push("extends");
  }
}

function configurationError(
  issues: readonly z.core.$ZodIssue[],
  parentPath: PropertyKey[] = [],
): ChefError {
  // Report schema paths and expectations, never dump supplied values or env.
  const details = issues
    .map((issue) => formatIssue(issue, parentPath))
    .join("\n");

  return new ChefError(`Ошибки в chef.config.ts:\n${details}`);
}

export function validateConfigValues(
  value: unknown,
): asserts value is ChefConfigValues {
  const result = chefConfigValuesSchema.safeParse(value, {
    error: z.locales.ru().localeError,
  });

  if (!result.success) {
    throw configurationError(result.error.issues);
  }
}
