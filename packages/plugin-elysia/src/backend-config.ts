import { ArchError } from "@micro-arch/core";
import type { BackendProxy } from "./types.js";

/** Also validates runtime factories in standalone builds, without importing the CLI. */
export function normalizeBackends(
  input: readonly BackendProxy[] = [],
): BackendProxy[] {
  if (!Array.isArray(input)) {
    throw new ArchError("backends: ожидался массив прокси");
  }
  const prefixes = new Set<string>();
  return input.map((backend: BackendProxy, index: number) => {
    const fail = (field: string, message: string): never => {
      throw new ArchError(`backends.${index}.${field}: ${message}`);
    };
    if (!backend || typeof backend !== "object") {
      return fail("from", "ожидался объект с from и to");
    }
    if (Object.keys(backend).some((key) => key !== "from" && key !== "to")) {
      return fail("from", "допускаются только поля from и to");
    }
    if (
      typeof backend.from !== "string" ||
      !/^\/(?:[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*(?:\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)*\/?)?$/.test(
        backend.from,
      )
    ) {
      return fail(
        "from",
        "укажите абсолютный путь без query, fragment, шаблонов или переходов ..",
      );
    }
    const from = backend.from.replace(/\/+$/, "") || "/";
    if (prefixes.has(from)) {
      return fail("from", "префиксы прокси не должны повторяться");
    }
    prefixes.add(from);
    let target: URL;
    try {
      if (
        typeof backend.to !== "string" ||
        !/^https?:\/\//.test(backend.to) ||
        /[\\\s?#]/.test(backend.to)
      ) {
        throw new Error();
      }
      target = new URL(backend.to);
      if (target.username || target.password) {
        throw new Error();
      }
    } catch {
      return fail(
        "to",
        "укажите HTTP(S) URL без учётных данных, query или fragment",
      );
    }
    return { from, to: target.href.replace(/\/+$/, "") };
  });
}
