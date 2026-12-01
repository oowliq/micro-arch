import { ChefError } from "@micro-chef/core";
import { z } from "zod";
import { chefConfigSchema } from "./schema";
import type { ChefConfig } from "./types";

function formatIssue(
  issue: z.core.$ZodIssue,
  parentPath: PropertyKey[] = [],
): string {
  const path = [...parentPath, ...issue.path];

  if (issue.code === "invalid_union") {
    return issue.errors
      .flat()
      .map((child) => formatIssue(child, path))
      .join("\n");
  }

  const fieldPath = path.length > 0 ? path.join(".") : "config";

  return `  ${fieldPath}: ${issue.message}`;
}

export function parseConfig(value: unknown): z.output<typeof chefConfigSchema> {
  const result = chefConfigSchema.safeParse(value, {
    error: z.locales.ru().localeError,
  });

  if (!result.success) {
    // Report schema paths and expectations, never dump supplied values or env.
    const details = result.error.issues
      .map((issue) => formatIssue(issue))
      .join("\n");

    throw new ChefError(`Ошибки в chef.config.ts:\n${details}`);
  }

  return result.data;
}

export function validateConfig(value: unknown): asserts value is ChefConfig {
  parseConfig(value);
}
