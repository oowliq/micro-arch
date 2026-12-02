import { z } from "zod";
import { ChefError } from "@micro-chef/core";
import type { ServerValue, ServerOptionsData } from "./types";

// Inspect the original value before Zod can strip special object keys.
export const serverOptionsSchema = z
  .unknown()
  .refine(
    (value) => {
      try {
        JSON.stringify(value, (key, entry: unknown) => {
          if (
            key === "__proto__" ||
            Object.is(entry, -0) ||
            (entry !== null &&
              typeof entry === "object" &&
              Object.getOwnPropertySymbols(entry).length > 0)
          ) {
            throw new TypeError();
          }
          return entry;
        });
        return true;
      } catch {
        return false;
      }
    },
    {
      error: "Используйте JSON-данные без циклов, Symbol, -0 и ключа __proto__",
    },
  )
  .pipe(z.record(z.string(), z.json()));

function freezeValues(value: ServerValue): void {
  if (value !== null && typeof value === "object") {
    for (const nested of Object.values(value)) {
      freezeValues(nested);
    }

    Object.freeze(value);
  }
}

/** Use the same immutable data contract for dev and the production snapshot. */
export function normalizeServerOptions(input: unknown = {}): ServerOptionsData {
  const parsed = serverOptionsSchema.safeParse(input);

  if (!parsed.success) {
    throw new ChefError(
      "server.options: ожидался JSON-объект без циклических ссылок",
    );
  }

  freezeValues(parsed.data);

  return parsed.data;
}
