import { ChefError } from "@micro-chef/core";
import { findRuntimeConfigSlot } from "@micro-chef/server";

/** Replace only the validated literal; concatenation preserves literal $ sequences. */
export function embedRuntimeConfig(source: string, serialized: string): string {
  const slot = findRuntimeConfigSlot(source);
  if (!slot) {
    throw new ChefError(
      "В JS отсутствует слот runtime-конфигурации: пересоберите приложение",
    );
  }

  return `${source.slice(0, slot.start)}${serialized}${source.slice(slot.end)}`;
}
