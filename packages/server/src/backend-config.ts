import { ChefError } from "@micro-chef/core";
import { z } from "zod";
import type { BackendProxy } from "./types";
import { responseHeadersSchema } from "./response-headers";

const prefixError =
  "укажите абсолютный путь без query, fragment, шаблонов или переходов ..";

const backendProxySchema = z.strictObject(
  {
    from: z
      .string({ error: prefixError })
      .regex(
        /^\/(?:[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*(?:\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)*\/?)?$/,
        prefixError,
      )
      .transform((value) => value.replace(/\/+$/, "") || "/"),
    to: z.string({ error: "ожидалась строка" }),
    headers: responseHeadersSchema.optional(),
    attributes: z
      .record(z.string(), z.string({ error: "ожидалась строка" }), {
        error: "ожидался объект строковых атрибутов",
      })
      .optional(),
  },
  {
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? "допускаются только поля from, to, headers и attributes"
        : "ожидался объект с from и to",
  },
);

export const backendsSchema = z
  .array(backendProxySchema, { error: "ожидался массив прокси" })
  .superRefine((backends, context) => {
    const prefixes = new Set<string>();

    for (const [index, backend] of backends.entries()) {
      if (prefixes.has(backend.from)) {
        context.addIssue({
          code: "custom",
          path: [index, "from"],
          message: "префиксы прокси не должны повторяться",
        });
      }

      prefixes.add(backend.from);
    }
  })
  .default([]);

/** Also validates runtime factories in standalone builds, without importing the CLI. */
export function normalizeBackends(input?: unknown): BackendProxy[] {
  const result = backendsSchema.safeParse(input);

  if (!result.success) {
    const details = result.error.issues.map(
      (issue) => `${["backends", ...issue.path].join(".")}: ${issue.message}`,
    );

    throw new ChefError(details.join("\n"));
  }

  return result.data;
}
