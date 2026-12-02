import { lstat, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ChefError } from "@micro-chef/core";
import type { ServerConfig } from "./types";

export async function findServerConfig(
  root: string,
): Promise<string | undefined> {
  const filename = resolve(root, "chef.server.config.ts");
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
    throw new ChefError("chef.server.config.ts должен быть доступным файлом");
  });

  if (!target.isFile()) {
    throw new ChefError("chef.server.config.ts должен быть доступным файлом");
  }

  return filename;
}

export function validateServerConfig(
  value: unknown,
): asserts value is ServerConfig {
  if (
    !value ||
    typeof value !== "object" ||
    !("configure" in value) ||
    typeof value.configure !== "function" ||
    Object.keys(value).some((key) => key !== "configure")
  ) {
    throw new ChefError(
      "chef.server.config.ts должен экспортировать объект с функцией configure",
    );
  }
}

export async function loadServerConfig(
  root: string,
): Promise<ServerConfig | undefined> {
  const filename = await findServerConfig(root);

  if (!filename) {
    return undefined;
  }

  let configuration: unknown;

  try {
    configuration = (await import(pathToFileURL(filename).href)).default;
  } catch (cause) {
    throw new ChefError("Не удалось загрузить chef.server.config.ts", 2, {
      cause,
    });
  }

  validateServerConfig(configuration);

  return configuration;
}
