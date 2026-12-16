import { lstat, stat, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ChefError } from "@micro-chef/core";
import type { ServerModule } from "./types";

export async function findServerModule(
  root: string,
): Promise<string | undefined> {
  const legacy = await lstat(resolve(root, "chef.server.config.ts")).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        return undefined;
      }
      throw error;
    },
  );
  if (legacy) {
    throw new ChefError(
      "chef.server.config.ts: переименуйте файл в chef.server.ts и замените configure на setup и/или routes",
    );
  }
  const filename = resolve(root, "chef.server.ts");
  const entry = await lstat(filename).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      return undefined;
    }

    throw error;
  });

  if (!entry) {
    return undefined;
  }

  const target = await stat(filename).catch(() => {
    throw new ChefError("chef.server.ts должен быть доступным файлом");
  });

  if (!target.isFile()) {
    throw new ChefError("chef.server.ts должен быть доступным файлом");
  }

  return filename;
}

export function validateServerModule(
  value: unknown,
  source = "Серверный модуль (server.modules / chef.server.ts)",
): asserts value is ServerModule {
  if (
    !value ||
    typeof value !== "object" ||
    (Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null) ||
    Object.entries(value).some(
      ([key, hook]) =>
        !["setup", "routes", "excludeAssets"].includes(key) ||
        typeof hook !== "function",
    )
  ) {
    throw new ChefError(
      `${source} должен экспортировать объект с необязательными функциями setup, routes и excludeAssets. Вместо configure используйте setup/routes`,
    );
  }
}

export function collectExcludedAssets(
  modules: readonly ServerModule[],
  command: "start" | "preview",
): string[] {
  return modules.flatMap(({ excludeAssets }) => {
    if (!excludeAssets) {
      return [];
    }
    const names = excludeAssets(command);
    if (
      !Array.isArray(names) ||
      names.some((name) => typeof name !== "string")
    ) {
      throw new ChefError(
        "Серверный модуль: excludeAssets должен вернуть массив имён файлов",
      );
    }
    return names;
  });
}

export async function findServerModules(
  root: string,
  references: readonly string[] = [],
): Promise<string[]> {
  const localModule = await findServerModule(root);
  const filenames: string[] = [];

  for (const [index, reference] of references.entries()) {
    try {
      const filename = await realpath(
        Bun.resolveSync(
          reference.startsWith("file:") ? fileURLToPath(reference) : reference,
          root,
        ),
      );
      if (!(await stat(filename)).isFile()) {
        throw new ChefError("Ожидался файл серверного модуля");
      }
      filenames.push(filename);
    } catch (cause) {
      throw new ChefError(
        `server.modules.${index}: не удалось найти файл серверного модуля`,
        2,
        { cause },
      );
    }
  }

  if (localModule) {
    filenames.push(await realpath(localModule));
  }

  const seen = new Set<string>();
  for (const filename of filenames) {
    if (seen.has(filename)) {
      throw new ChefError(`Серверный модуль подключён повторно: ${filename}`);
    }
    seen.add(filename);
  }
  return filenames;
}

export async function loadServerModules(
  root: string,
  references: readonly string[] = [],
): Promise<ServerModule[]> {
  const modules: ServerModule[] = [];
  for (const filename of await findServerModules(root, references)) {
    let configuration: unknown;
    try {
      configuration = (await import(pathToFileURL(filename).href)).default;
    } catch (cause) {
      throw new ChefError(
        `Не удалось загрузить серверный модуль: ${filename}`,
        2,
        { cause },
      );
    }
    validateServerModule(configuration, filename);
    modules.push(configuration);
  }
  return modules;
}
