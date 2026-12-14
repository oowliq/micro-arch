import {
  mkdtemp,
  readdir,
  lstat,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ChefError } from "@micro-chef/core";
import {
  normalizeServerOptions,
  normalizeRuntimeConfig,
  type ServerBuildInput,
} from "@micro-chef/server";
import { findServerModules } from "./server-module";
import type { ProductionMetadata } from "./types";
import { prepareStaticAssets } from "./static-assets";
import { createResponseHeaderPolicy } from "./response-headers";
import { serverOutputDirectory } from "./artifact";

export async function buildProduction(
  root: string,
  directory: string,
  settings: Omit<ProductionMetadata, "files">,
  projectConfigFile = resolve(root, "chef.config.ts"),
  buildFiles?: Pick<ServerBuildInput, "inputFiles" | "publicAssets">,
) {
  createResponseHeaderPolicy(
    settings.responseHeaders,
    settings.backends,
  ).validateCsp(settings.csp);
  const { modules, ...runtimeSettings } = settings;
  const serverModuleFiles =
    buildFiles?.inputFiles ?? (await findServerModules(root, modules));
  const projectConfigPath = await realpath(projectConfigFile).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        return resolve(projectConfigFile);
      }
      throw error;
    },
  );
  const serverDirectory = join(directory, serverOutputDirectory);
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

  const publicAssets =
    buildFiles?.publicAssets ?? (await listPreparedAssets(directory));
  const files = publicAssets.filter(
    (name) =>
      !name.startsWith(`${serverOutputDirectory}/`) &&
      !name.split("/").some((part) => part.startsWith(".")),
  );
  const metadata: ProductionMetadata = {
    ...runtimeSettings,
    runtimeConfig: settings.runtimeConfig
      ? {
          ...settings.runtimeConfig,
          variables: normalizeRuntimeConfig(settings.runtimeConfig.variables),
        }
      : undefined,
    options: normalizeServerOptions(settings.options),
    files,
    assets: await prepareStaticAssets(
      directory,
      files,
      settings.runtimeConfig?.assets,
    ),
  };
  const temporary = await mkdtemp(join(tmpdir(), "chef-server-build-"));

  try {
    const entry = join(temporary, "index.ts");

    await writeFile(
      entry,
      `
import { startProduction, runStandalone } from ${JSON.stringify(fileURLToPath(new URL("./production.js", import.meta.url)))};
import { dirname } from "node:path";
const metadata = JSON.parse(${JSON.stringify(JSON.stringify(metadata))});
const loadConfiguration = async () => {
  return [${serverModuleFiles.map((filename) => `(await import(${JSON.stringify(filename)})).default`).join(",\n")}];
};
export const start = (overrides = {}) => startProduction(loadConfiguration, metadata, dirname(dirname(import.meta.path)), overrides);
if (import.meta.main) { await runStandalone(() => start()); }
`,
    );
    const result = await Bun.build({
      throw: false,
      entrypoints: [entry],
      outdir: serverDirectory,
      target: "bun",
      format: "esm",
      env: "disable",
      // Bun otherwise folds NODE_ENV even with env injection disabled.
      define: { "process.env.NODE_ENV": "process.env.NODE_ENV" },
      packages: "bundle",
      sourcemap: "none",
      minify: false,
      plugins: [
        {
          name: "chef-server-config",

          setup(build) {
            build.onLoad({ filter: /.*/ }, async (args) => {
              if ((await realpath(args.path)) === projectConfigPath) {
                throw new ChefError(
                  "chef.server.ts не должен импортировать основной конфиг проекта",
                );
              }
              if (
                /node_modules\/(?:@rsbuild\/core|@rspack\/(?:core|binding))\//.test(
                  args.path.replaceAll("\\", "/"),
                )
              ) {
                throw new ChefError(
                  "Серверная конфигурация зависит от сборщика. chef.server.ts не должен импортировать chef.config.ts или сборочные плагины.",
                );
              }
            });
          },
        },
      ],
    });

    if (!result.success) {
      const diagnostics = result.logs
        .filter((message) => message.level === "error")
        .map((message) => Bun.inspect(message, { colors: false }));

      throw new ChefError(
        ["Не удалось собрать production-сервер Elysia", ...diagnostics].join(
          "\n",
        ),
        1,
      );
    }
  } catch (cause) {
    if (cause instanceof ChefError) {
      throw cause;
    }

    throw new ChefError("Не удалось собрать production-сервер Elysia", 1, {
      cause,
    });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

/** Direct callers can supply a prepared directory without a compiler inventory. */
async function listPreparedAssets(directory: string): Promise<string[]> {
  const entries = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const full = join(entry.parentPath, entry.name);
      return full.slice(directory.length + 1).replaceAll("\\", "/");
    });
}
