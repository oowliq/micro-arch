import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { ArchError } from "@micro-arch/core";
import type { EnvLoaderContext } from "../configuration/environment";

const environmentSchema = z.record(
  z
    .string()
    .min(1)
    .refine((key) => !key.includes("=") && !key.includes("\0")),
  z.string().refine((value) => !value.includes("\0")),
);

export async function loadRemoteEnvironment(
  context: EnvLoaderContext,
): Promise<Record<string, string> | undefined> {
  const path = join(context.root, "arch.env.ts");

  context.signal.throwIfAborted();

  try {
    const file = await lstat(path);

    if (!file.isFile() && !file.isSymbolicLink()) {
      throw new ArchError("Ожидался файл");
    }
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") {
      return;
    }

    throw new ArchError(`Не удалось прочитать загрузчик окружения: ${path}`);
  }

  let values: unknown;

  try {
    const module = await import(pathToFileURL(path).href);

    if (typeof module.default !== "function") {
      throw new ArchError("Ожидалась функция загрузки окружения");
    }

    context.signal.throwIfAborted();
    values = await module.default(Object.freeze({ ...context }));
  } catch {
    context.signal.throwIfAborted();
    // User errors can include credentials or response bodies, even in their stack/cause.
    throw new ArchError(`Не удалось выполнить загрузчик окружения: ${path}`);
  }

  context.signal.throwIfAborted();
  try {
    return environmentSchema.parse(values);
  } catch {
    throw new ArchError(
      `Загрузчик ${path} должен вернуть Record<string, string> с непустыми именами без = и NUL, значениями без NUL`,
    );
  }
}
