import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "dotenv";
import { expand } from "dotenv-expand";
import { ChefError } from "@micro-chef/core";

/** Read local files without changing the environment until all files succeed. */
export async function loadEnvironment(
  root: string,
  mode: string,
): Promise<Record<string, string>> {
  if (mode === "local") {
    throw new ChefError('Режим "local" зарезервирован для файлов .env.local');
  }

  const parsed: Record<string, string> = {};
  const filenames = [
    ".env",
    ".env.local",
    `.env.${mode}`,
    `.env.${mode}.local`,
  ];

  for (const filename of filenames) {
    const path = join(root, filename);

    try {
      Object.assign(parsed, parse(await readFile(path)));
    } catch (cause) {
      if (
        cause instanceof Error &&
        "code" in cause &&
        cause.code === "ENOENT"
      ) {
        continue;
      }

      throw new ChefError(`Не удалось прочитать файл окружения: ${path}`, 2, {
        cause,
      });
    }
  }

  // Existing values, including empty strings, always win and are never expanded.
  for (const key of Object.keys(parsed)) {
    if (process.env[key] !== undefined) {
      delete parsed[key];
    }
  }

  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );

  expand({ parsed, processEnv: inherited });
  return parsed;
}

/** Own all applied layers so cleanup compares against each key's final value. */
export function createEnvironment() {
  const entries = new Map<
    string,
    { original: string | undefined; value: string }
  >();
  let released = false;

  return {
    apply(values: Readonly<Record<string, string>>) {
      for (const [name, value] of Object.entries(values)) {
        const key = process.platform === "win32" ? name.toUpperCase() : name;
        const previous = entries.get(key);
        const original = previous ? previous.original : process.env[key];

        entries.set(key, { original, value });
        process.env[key] = value;
      }
    },

    dispose() {
      if (released) {
        return;
      }

      released = true;

      for (const [key, { original, value }] of entries) {
        if (process.env[key] !== value) {
          continue;
        }

        if (original === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = original;
        }
      }
    },
  };
}
