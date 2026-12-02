import { ChefError } from "@micro-chef/core";
import { z } from "zod";
import {
  chefConfigSchema,
  chefConfigInputSchema,
  chefConfigValuesSchema,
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
    return `  ${path.map(String).join(".")}.configure: перенесите обработчики в chef.server.config.ts`;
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

export function validateConfigInput(
  value: unknown,
): asserts value is ChefConfig {
  const result = chefConfigInputSchema.safeParse(value, {
    error: z.locales.ru().localeError,
  });

  if (!result.success) {
    throw configurationError(result.error.issues);
  }
}

function configurationError(issues: readonly z.core.$ZodIssue[]): ChefError {
  // Report schema paths and expectations, never dump supplied values or env.
  const details = issues.map((issue) => formatIssue(issue)).join("\n");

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
