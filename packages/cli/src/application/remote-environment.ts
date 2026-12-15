import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { ChefError, traceSkip, traceStep, type Logger } from "@micro-chef/core";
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
  logger?: Logger,
): Promise<Record<string, string> | undefined> {
  const path = join(context.root, "chef.env.ts");

  context.signal.throwIfAborted();

  try {
    const file = await lstat(path);

    if (!file.isFile() && !file.isSymbolicLink()) {
      throw new ChefError("Ожидался файл");
    }
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") {
      traceSkip(logger, "chef.env.ts", "файл отсутствует");
      return;
    }

    throw new ChefError(`Не удалось прочитать загрузчик окружения: ${path}`);
  }

  return traceStep(logger, "Загрузка chef.env.ts", () =>
    executeLoader(path, context),
  );
}

async function executeLoader(path: string, context: EnvLoaderContext) {
  let values: unknown;

  try {
    const module = await import(pathToFileURL(path).href);

    if (typeof module.default !== "function") {
      throw new ChefError("Ожидалась функция загрузки окружения");
    }

    context.signal.throwIfAborted();
    values = await module.default(Object.freeze({ ...context }));
  } catch {
    context.signal.throwIfAborted();
    // User errors can include credentials or response bodies, even in their stack/cause.
    throw new ChefError(`Не удалось выполнить загрузчик окружения: ${path}`);
  }

  context.signal.throwIfAborted();
  try {
    return environmentSchema.parse(values);
  } catch {
    throw new ChefError(
      `Загрузчик ${path} должен вернуть Record<string, string> с непустыми именами без = и NUL, значениями без NUL`,
    );
  }
}
