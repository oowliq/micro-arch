import {
  mkdtemp,
  readdir,
  realpath,
  lstat,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ChefError } from "@micro-chef/core";
import { projectServerConfig } from "./project-config";
import type { ProductionMetadata } from "./types";

export async function buildProduction(
  configFile: string,
  directory: string,
  settings: Omit<ProductionMetadata, "files">,
) {
  configFile = await realpath(configFile);
  const serverDirectory = join(directory, "server");
  const existing = await lstat(serverDirectory).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        return undefined;
      }

      throw error;
    },
  );

  if (existing?.isSymbolicLink()) {
    throw new ChefError(
      "Каталог серверной сборки не должен быть символической ссылкой",
    );
  }

  const entries = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const full = join(entry.parentPath, entry.name);

      return full.slice(directory.length + 1).replaceAll("\\", "/");
    })
    .filter(
      (name) =>
        !name.startsWith("server/") &&
        !name.split("/").some((part) => part.startsWith(".")),
    );
  const metadata: ProductionMetadata = { ...settings, files };
  const temporary = await mkdtemp(join(tmpdir(), "chef-server-build-"));

  try {
    const entry = join(temporary, "index.ts");

    await writeFile(
      entry,
      `
import configuration from ${JSON.stringify(configFile)};
import { startProduction, runStandalone } from ${JSON.stringify(fileURLToPath(new URL("./production.js", import.meta.url)))};
import { dirname } from "node:path";
const metadata = ${JSON.stringify(metadata)};
export const start = (overrides = {}) => startProduction(configuration, metadata, dirname(dirname(import.meta.path)), overrides);
if (import.meta.main) { await runStandalone(() => start()); }
`,
    );
    const result = await Bun.build({
      entrypoints: [entry],
      outdir: join(directory, "server"),
      target: "bun",
      format: "esm",
      env: "disable",
      packages: "bundle",
      sourcemap: "none",
      minify: false,
      plugins: [
        {
          name: "chef-server-config",

          setup(build) {
            build.onLoad({ filter: /\.[cm]?[jt]s$/ }, async (args) => {
              if (
                /node_modules\/(?:@rsbuild\/core|@rspack\/(?:core|binding))\//.test(
                  args.path.replaceAll("\\", "/"),
                )
              ) {
                throw new ChefError(
                  "Серверная конфигурация зависит от сборщика. Вынесите build-only настройки в rsbuild/plugins явного объекта chef.config.ts; они не должны использоваться серверными обработчиками.",
                );
              }

              if (args.path !== configFile) {
                return;
              }

              return {
                contents: projectServerConfig(
                  await Bun.file(configFile).text(),
                  configFile,
                ),
                loader: "ts",
              };
            });
          },
        },
      ],
    });

    if (!result.success) {
      throw new ChefError("Не удалось собрать production-сервер", 1);
    }
  } catch (cause) {
    throw new ChefError("Не удалось собрать production-сервер Elysia", 1, {
      cause,
    });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
