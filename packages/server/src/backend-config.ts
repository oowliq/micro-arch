import { ArchError } from "@micro-arch/core";
import { z } from "zod";
import type { BackendProxy } from "./types";

const prefixError =
  "укажите абсолютный путь без query, fragment, шаблонов или переходов ..";
const targetError =
  "укажите HTTP(S) URL без учётных данных, query или fragment";

const backendProxySchema = z.strictObject(
  {
    from: z
      .string({ error: prefixError })
      .regex(
        /^\/(?:[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*(?:\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)*\/?)?$/,
        prefixError,
      )
      .transform((value) => value.replace(/\/+$/, "") || "/"),
    to: z.string({ error: targetError }).transform((value, context) => {
      const target = URL.parse(value);

      if (
        !/^https?:\/\//.test(value) ||
        /[\\\s?#]/.test(value) ||
        !target ||
        target.username ||
        target.password
      ) {
        context.addIssue({ code: "custom", message: targetError });

        return z.NEVER;
      }

      return target.href.replace(/\/+$/, "");
    }),
  },
  {
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? "допускаются только поля from и to"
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

    throw new ArchError(details.join("\n"));
  }

  return result.data;
}
