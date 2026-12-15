import { join } from "node:path";
import { ChefError, traceSkip, type CommandContext } from "@micro-chef/core";
import { federationContainerName } from "@micro-chef/runtime/internal";
import type { BuildConfig } from "@micro-chef/plugin-rsbuild";
import type { FederationOptions } from "./config";
import {
  resolveFederationRemote,
  resolveFederationContainers,
} from "./remotes";

const remoteTypesTimeoutMs = 5_000;

export function automaticTypesDisabled(): boolean {
  return ["1", "true"].includes(
    process.env.CHEF_TYPES_DISABLED?.toLowerCase() ?? "",
  );
}

export async function consumeRemoteTypes(
  options: FederationOptions,
  context: CommandContext,
): Promise<void> {
  if (!options.remotes?.length) {
    traceSkip(
      context.logger,
      "chef:federation · получение типов",
      "нет remotes",
    );
    return;
  }

  const typesOrigin =
    options.typesOrigin ??
    (context.command === "dev" ? options.devOrigin : undefined);
  const remotes = options.remotes.map((remote) => {
    const { name, entry } = resolveFederationRemote(remote);

    if (entry.startsWith("/") && !typesOrigin) {
      throw new ChefError(
        `Для получения типов ${name} задайте federation.typesOrigin или абсолютный entry`,
        1,
      );
    }

    return { name, entry: new URL(entry, typesOrigin).href };
  });
  const containers = resolveFederationContainers(
    `@${context.app.scope}/${context.app.name}`,
    remotes,
  );
  const { DTSManager } = await import("@module-federation/dts-plugin/core");
  const host = {
    context: context.root,
    moduleFederationConfig: containers,
    abortOnError: true,
    maxRetries: 1,
    timeout: remoteTypesTimeoutMs,
  };
  const manager = new DTSManager({ host });

  context.signal.throwIfAborted();
  const { downloadPromisesResult } = await manager.consumeArchiveTypes(host);
  context.signal.throwIfAborted();
  const failedNames = remotes
    .filter((_, index) => {
      const download = downloadPromisesResult[index];

      return !download || download.status === "rejected" || !download.value;
    })
    .map((remote) => remote.name);

  if (failedNames.length) {
    throw new ChefError(
      `Не удалось получить типы микрофронтов: ${failedNames.join(", ")}. Проверьте доступность manifest и опубликованных типов.`,
      1,
    );
  }

  context.logger.info("Типы подключаемых микрофронтов обновлены");
}

export async function generateFederationTypes(
  options: FederationOptions,
  context: CommandContext<BuildConfig>,
): Promise<void> {
  await consumeRemoteTypes(options, context);

  if (!Object.keys(options.exposes ?? {}).length) {
    traceSkip(
      context.logger,
      "chef:federation · генерация типов",
      "нет exposes",
    );
    return;
  }

  const tsConfigPath = join(context.root, "tsconfig.json");

  if (!(await Bun.file(tsConfigPath).exists())) {
    throw new ChefError(
      "Для генерации типов exposes нужен tsconfig.json в корне проекта",
      1,
    );
  }

  const { generateTypes } = await import("@module-federation/dts-plugin/core");

  context.signal.throwIfAborted();

  try {
    await generateTypes({
      remote: {
        context: context.root,
        outputDir: context.config.output.dir,
        tsConfigPath,
        moduleFederationConfig: {
          name: federationContainerName(
            `@${context.app.scope}/${context.app.name}`,
          ),
          exposes: { ...options.exposes },
        },
        generateAPITypes: true,
        abortOnError: true,
      },
    });
  } catch (cause) {
    throw new ChefError(
      "Не удалось сгенерировать типы exposes. Проверьте TypeScript и tsconfig.json проекта.",
      1,
      { cause },
    );
  }

  context.signal.throwIfAborted();
  context.logger.info("Типы экспортируемых модулей созданы");
}
