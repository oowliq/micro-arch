import { existsSync, lstatSync, realpathSync } from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import { ChefError } from "@micro-chef/core";
import type { NormalizedConfig, Rspack } from "@rsbuild/core";

const protectedProjectDirectories = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
]);

function containsPath(directory: string, path: string): boolean {
  const child = relative(directory, path);
  return child !== ".." && !child.startsWith(`..${sep}`) && !isAbsolute(child);
}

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

  if (realOutput === realRoot || !containsPath(realRoot, realOutput)) {
    throw new ChefError(
      "Некорректный output.dir: нужен вложенный каталог внутри root",
    );
  }

  for (const path of [
    relative(resolve(root), resolve(root, output)),
    relativeOutputPath,
  ]) {
    if (
      path
        .split(sep)
        .some((part) => protectedProjectDirectories.has(part.toLowerCase()))
    ) {
      throw new ChefError(
        "Некорректный output.dir: служебный каталог проекта не может быть каталогом сборки",
      );
    }
  }

  if (
    entry &&
    containsPath(realOutput, resolveCanonicalPath(resolve(root, entry)))
  ) {
    throw new ChefError(
      "Некорректный output.dir: каталог содержит исходный entry",
    );
  }
}

export function validateBuildInputs(
  root: string,
  output: string,
  inputs: readonly string[],
): void {
  const realOutput = resolveCanonicalPath(output);
  for (const input of inputs) {
    const path = resolve(root, input);
    if (
      containsPath(output, path) ||
      containsPath(realOutput, resolveCanonicalPath(path))
    ) {
      throw new ChefError(
        "Некорректный output.dir: каталог содержит конфигурацию или исходный файл сервера",
      );
    }
  }
}

async function publicDirectoryFiles(cwd: string, ignore: string[]) {
  const { glob } = await import("tinyglobby");
  const files = await glob("**/*", { cwd, dot: true });
  if (!ignore.length) {
    return files;
  }

  // Match Rsbuild's copy filter: negations apply to the ignored set, and
  // skipping an entire directory also skips all its descendants.
  const ignored = new Set(
    await glob(ignore, { cwd, dot: true, onlyFiles: false }),
  );
  return files.filter((file) => {
    for (
      let slash = file.indexOf("/");
      slash !== -1;
      slash = file.indexOf("/", slash + 1)
    ) {
      if (ignored.has(file.slice(0, slash + 1))) {
        return false;
      }
    }
    return !ignored.has(file);
  });
}

/** Rsbuild copies publicDir independently of Rspack's compilation assets. */
export async function collectPublicFiles(
  config: NormalizedConfig,
  output: string,
  reservedPaths?: readonly string[],
): Promise<Set<string>> {
  const realOutput = resolveCanonicalPath(output);
  const files = new Set<string>();
  for (const environment of Object.values(config.environments)) {
    for (const { name, copyOnBuild, ignore } of environment.server.publicDir) {
      if (
        copyOnBuild === false ||
        (copyOnBuild !== true && environment.output.target === "node") ||
        !existsSync(name)
      ) {
        continue;
      }
      const source = realpathSync(name);
      if (
        containsPath(output, name) ||
        containsPath(realOutput, source) ||
        containsPath(source, realOutput)
      ) {
        throw new ChefError(
          "Некорректный output.dir: каталог сборки пересекается с server.publicDir",
        );
      }
      for (const file of await publicDirectoryFiles(name, ignore)) {
        files.add(file);
      }
    }
  }
  validateOutputAssets(output, [...files], reservedPaths);
  return files;
}

function validateRelativeAssetPath(name: string): void {
  if (
    !name ||
    /[\\:\0]/.test(name) ||
    name.startsWith("/") ||
    name.split("/").some((part) => !part || /[. ]$/.test(part))
  ) {
    throw new ChefError(
      `Путь клиентского файла должен быть относительным внутри output.dir: ${name}`,
    );
  }
}

export function validateOutputAssets(
  directory: string,
  names: readonly string[],
  reservedPaths: readonly string[] = [],
): void {
  const output = resolveCanonicalPath(directory);
  for (const reserved of reservedPaths) {
    validateRelativeAssetPath(reserved);
  }
  const reserved = reservedPaths.map((path) => path.toLowerCase());

  for (const name of names) {
    validateRelativeAssetPath(name);
    const path = resolveCanonicalPath(resolve(output, name));
    if (!containsPath(output, path) || path === output) {
      throw new ChefError(
        `Путь клиентского файла выходит за пределы output.dir: ${name}`,
      );
    }

    // Compare canonical paths too, including aliases into a provider-owned directory.
    const paths = [
      name.toLowerCase(),
      relative(output, path).split(sep).join("/").toLowerCase(),
    ];
    for (const reservation of reserved) {
      if (
        paths.some(
          (asset) =>
            asset === reservation ||
            asset.startsWith(`${reservation}/`) ||
            reservation.startsWith(`${asset}/`),
        )
      ) {
        throw new ChefError(
          `Путь клиентского файла зарезервирован серверным провайдером: ${name}`,
        );
      }
    }
  }
}

export function createOutputValidationPlugin(
  root: string,
  configuredOutput: string,
  reservedPaths: readonly string[] = [],
): Rspack.RspackPluginInstance {
  return {
    apply(compiler) {
      compiler.hooks.emit.tap(
        { name: "chef:output-contract", stage: Number.MAX_SAFE_INTEGER },
        (compilation) => {
          const outputDirectory = compiler.options.output.path;
          if (!outputDirectory) {
            throw new ChefError("Не задан каталог вывода компилятора");
          }
          validateOutputRoot(root, outputDirectory, configuredOutput);
          validateOutputAssets(
            outputDirectory,
            compilation.getAssets().map(({ name }) => name),
            reservedPaths,
          );
        },
      );
    },
  };
}
