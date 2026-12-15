import { randomUUID } from "node:crypto";
import { lstat, readFile, rename, rm, writeFile } from "node:fs/promises";
import { ChefError } from "@micro-chef/core";

interface SourceFile {
  text: string;
  mode: number;
}

export async function readOptionalFile(
  path: string,
): Promise<SourceFile | undefined> {
  try {
    const file = await lstat(path);
    if (!file.isFile()) {
      throw new ChefError(`Ожидался обычный файл: ${path}`);
    }

    return { text: await readFile(path, "utf8"), mode: file.mode };
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") {
      return undefined;
    }

    throw cause;
  }
}

export async function writeIfChanged(
  path: string,
  previous: SourceFile | undefined,
  text: string,
) {
  if (previous?.text === text) {
    return;
  }

  if (!previous) {
    await writeFile(path, text, { flag: "wx" });
    return;
  }

  // При ошибке записи исходный файл с ручными декларациями останется целым.
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, text, { flag: "wx", mode: previous.mode });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
