import { lstatSync, realpathSync } from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import { ChefError } from "@micro-chef/core";

// Resolve existing ancestors too: output itself often does not exist yet.
function resolveCanonicalPath(path: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }

    try {
      if (lstatSync(path).isSymbolicLink()) {
        throw new ChefError(
          "Некорректный output.dir: символическая ссылка ведёт в отсутствующий каталог",
        );
      }
    } catch (statError) {
      if ((statError as NodeJS.ErrnoException).code !== "ENOENT") {
        throw statError;
      }
    }

    const parent = dirname(path);

    if (parent === path) {
      throw error;
    }

    return resolve(resolveCanonicalPath(parent), basename(path));
  }
}

export function validateOutputRoot(
  root: string,
  nativeOutput: string,
  configuredOutput: string,
): void {
  if (resolve(root, nativeOutput) !== resolve(root, configuredOutput)) {
    throw new ChefError(
      "Нативный каталог вывода должен совпадать с output.dir; задайте каталог через output.dir или --out-dir",
    );
  }
}

export function validateOutputDirectory(
  root: string,
  output: string,
  entry?: string,
): void {
  const realRoot = resolveCanonicalPath(resolve(root));
  const realOutput = resolveCanonicalPath(resolve(root, output));
  const relativeOutputPath = relative(realRoot, realOutput);

  if (
    !relativeOutputPath ||
    relativeOutputPath === ".." ||
    relativeOutputPath.startsWith(`..${sep}`) ||
    isAbsolute(relativeOutputPath)
  ) {
    throw new ChefError(
      "Некорректный output.dir: нужен вложенный каталог внутри root",
    );
  }

  if (entry) {
    const relativeEntryPath = relative(
      realOutput,
      resolveCanonicalPath(resolve(root, entry)),
    );

    if (
      !relativeEntryPath ||
      (!relativeEntryPath.startsWith(`..${sep}`) &&
        relativeEntryPath !== ".." &&
        !isAbsolute(relativeEntryPath))
    ) {
      throw new ChefError(
        "Некорректный output.dir: каталог содержит исходный entry",
      );
    }
  }
}
