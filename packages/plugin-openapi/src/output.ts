import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { ChefError } from "@micro-chef/core";

const ownershipFile = ".chef-openapi.json";
const ownershipContent =
  '{"generator":"@micro-chef/plugin-openapi","version":1}\n';

export function containsDirectory(parent: string, child: string): boolean {
  const path = relative(parent, child);

  return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
}

export async function resolveOutputDirectory(
  root: string,
  directory: string,
): Promise<string> {
  if (typeof directory !== "string" || !directory.trim()) {
    throw new ChefError("OpenAPI: outputDir должен быть непустым путём");
  }

  const projectRoot = await realpath(root);
  const requestedOutput = resolve(root, directory);
  // An absolute path may use the same symlink spelling as the project root.
  const output = containsDirectory(resolve(root), requestedOutput)
    ? resolve(projectRoot, relative(resolve(root), requestedOutput))
    : requestedOutput;
  const segments = relative(projectRoot, output).split(sep);

  if (
    output === projectRoot ||
    !containsDirectory(projectRoot, output) ||
    segments.some((segment) =>
      ["node_modules", ".git"].includes(segment.toLowerCase()),
    )
  ) {
    throw new ChefError(
      "OpenAPI: outputDir должен быть отдельным каталогом внутри проекта, вне node_modules и .git",
    );
  }

  let current = projectRoot;

  for (const segment of segments) {
    current = join(current, segment);

    try {
      const entry = await lstat(current);

      if (!entry.isDirectory() || entry.isSymbolicLink()) {
        throw new ChefError(
          "OpenAPI: outputDir не должен проходить через файлы или символические ссылки",
        );
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        break;
      }

      throw error;
    }
  }

  return output;
}

export async function assertGeneratedDirectory(output: string): Promise<void> {
  let entries: string[];

  try {
    entries = await readdir(output);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return;
    }

    throw error;
  }

  if (!entries.length) {
    return;
  }

  try {
    if (
      (await readFile(join(output, ownershipFile), "utf8")) === ownershipContent
    ) {
      return;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  throw new ChefError(
    "OpenAPI: outputDir содержит пользовательские файлы; выберите отдельный пустой каталог",
  );
}

/** Generate beside the destination so publication stays on the same filesystem. */
export async function writeGeneratedDirectory(
  output: string,
  generate: (staging: string) => Promise<void>,
): Promise<void> {
  await assertGeneratedDirectory(output);
  await mkdir(dirname(output), { recursive: true });
  const staging = await mkdtemp(join(dirname(output), ".chef-openapi-"));
  const previous = `${staging}-previous`;
  let movedPrevious = false;

  try {
    await generate(staging);
    await writeFile(join(staging, ownershipFile), ownershipContent);
    await assertGeneratedDirectory(output);

    try {
      await rename(output, previous);
      movedPrevious = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }

    try {
      await rename(staging, output);
    } catch (error) {
      if (movedPrevious) {
        await rename(previous, output);
      }

      throw error;
    }

    await rm(previous, { recursive: true, force: true });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
