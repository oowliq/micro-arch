import { lstat, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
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
): asserts value is ServerModule {
  if (
    !value ||
    typeof value !== "object" ||
    (Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null) ||
    Object.entries(value).some(
      ([key, hook]) =>
        !["setup", "routes"].includes(key) || typeof hook !== "function",
    )
  ) {
    throw new ChefError(
      "chef.server.ts должен экспортировать объект с необязательными функциями setup и routes; configure заменён на setup/routes",
    );
  }
}

export async function loadServerModule(
  root: string,
): Promise<ServerModule | undefined> {
  const filename = await findServerModule(root);

  if (!filename) {
    return undefined;
  }

  let configuration: unknown;

  try {
    configuration = (await import(pathToFileURL(filename).href)).default;
  } catch (cause) {
    throw new ChefError("Не удалось загрузить chef.server.ts", 2, {
      cause,
    });
  }

  validateServerModule(configuration);

  return configuration;
}
