import { join } from "node:path";
import { ArchError, type CommandContext } from "@micro-arch/core";
import type { BuildConfig } from "@micro-arch/plugin-rsbuild";
import type { FederationOptions } from "./config";
import {
  federationContainerName,
  resolveFederationRemote,
  resolveFederationRemotes,
} from "./remotes";

export function automaticTypesDisabled(): boolean {
  return ["1", "true"].includes(
    process.env.ARCH_TYPES_DISABLED?.toLowerCase() ?? "",
  );
}

export async function consumeRemoteTypes(
  options: FederationOptions,
  context: CommandContext,
): Promise<void> {
  if (!options.remotes?.length) {
    return;
  }

  const remotes = options.remotes.map((remote) => {
    const { name, entry } = resolveFederationRemote(remote);

    if (entry.startsWith("/") && !options.typesOrigin) {
      throw new ArchError(
        `Для получения типов ${name} задайте federation.typesOrigin или абсолютный entry`,
        1,
      );
    }

    return { name, entry: new URL(entry, options.typesOrigin).href };
  });
  const { DTSManager } = await import("@module-federation/dts-plugin/core");
  const host = {
    context: context.root,
    moduleFederationConfig: {
      name: federationContainerName(
        `@${context.app.scope}/${context.app.name}`,
      ),
      remotes: resolveFederationRemotes(remotes),
    },
    abortOnError: true,
    maxRetries: 1,
    timeout: 5000,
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
    throw new ArchError(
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
    return;
  }

  const tsConfigPath = join(context.root, "tsconfig.json");

  if (!(await Bun.file(tsConfigPath).exists())) {
    throw new ArchError(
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
    throw new ArchError(
      "Не удалось сгенерировать типы exposes. Проверьте TypeScript и tsconfig.json проекта.",
      1,
      { cause },
    );
  }

  context.signal.throwIfAborted();
  context.logger.info("Типы экспортируемых модулей созданы");
}
