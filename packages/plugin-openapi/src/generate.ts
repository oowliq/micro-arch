import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { ChefError, traceSkip, type CommandContext } from "@micro-chef/core";
import { backendsSchema, type BackendProxy } from "@micro-chef/server";
import { z } from "zod";
import type { OpenApiOptions } from "./config";
import {
  assertGeneratedDirectory,
  containsDirectory,
  resolveOutputDirectory,
  writeGeneratedDirectory,
} from "./output";

const dependencyMap = z.record(z.string(), z.string()).optional();
const packageSchema = z.object({
  dependencies: dependencyMap,
  devDependencies: dependencyMap,
  optionalDependencies: dependencyMap,
  peerDependencies: dependencyMap,
});

export async function detectGenerators(root: string) {
  let manifest: z.infer<typeof packageSchema>;

  try {
    manifest = packageSchema.parse(
      JSON.parse(await readFile(join(root, "package.json"), "utf8")),
    );
  } catch {
    throw new ChefError(
      "OpenAPI: не удалось прочитать зависимости package.json проекта",
    );
  }

  const dependencies = new Set(
    Object.values(manifest).flatMap((group) => Object.keys(group ?? {})),
  );

  return {
    faker: dependencies.has("@faker-js/faker"),
    reactQuery: dependencies.has("@tanstack/react-query"),
    msw: dependencies.has("msw"),
  };
}

interface GenerationTarget {
  backend: BackendProxy;
  schema: string;
  output: string;
}

async function resolveTargets(
  options: OpenApiOptions,
  context: CommandContext,
): Promise<GenerationTarget[]> {
  const { backends } = z
    .object({ backends: backendsSchema })
    .parse(context.config);
  const targets: GenerationTarget[] = [];

  for (const [index, backend] of backends.entries()) {
    context.signal.throwIfAborted();
    const schema = await options.schema(backend);

    if (schema === undefined) {
      traceSkip(
        context.logger,
        `chef:openapi · backends[${index}]`,
        "schema не вернула адрес",
      );
      continue;
    }

    try {
      const url = new URL(schema);

      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.hash
      ) {
        throw new Error("Invalid schema URL");
      }
    } catch {
      throw new ChefError(
        `OpenAPI ${backend.from}: schema должен вернуть абсолютный HTTP(S) URL без credentials и fragment`,
      );
    }

    const directory =
      typeof options.outputDir === "function"
        ? options.outputDir(backend)
        : join(
            options.outputDir,
            `backend${backend.from.replaceAll("/", "-")}`,
          );
    const output = await resolveOutputDirectory(context.root, directory);

    if (
      targets.some(
        (target) =>
          containsDirectory(
            target.output.toLowerCase(),
            output.toLowerCase(),
          ) ||
          containsDirectory(output.toLowerCase(), target.output.toLowerCase()),
      )
    ) {
      throw new ChefError(
        "OpenAPI: каталоги бэкендов пересекаются; задайте разные пути через callback outputDir",
      );
    }

    await assertGeneratedDirectory(output);
    targets.push({ backend, schema, output });
  }

  return targets;
}

export async function generateOpenApi(
  options: OpenApiOptions,
  context: CommandContext,
): Promise<void> {
  context.signal.throwIfAborted();
  const targets = await resolveTargets(options, context);

  if (!targets.length) {
    context.logger.info("OpenAPI: нет бэкендов для генерации");
    return;
  }

  const generators = await detectGenerators(context.root);
  const { generateBackend } = await import("./kubb");

  for (const target of targets) {
    context.signal.throwIfAborted();
    context.logger.info(`OpenAPI ${target.backend.from}: генерация…`);

    try {
      await writeGeneratedDirectory(target.output, async (output) => {
        await generateBackend({ ...target, output }, generators, context);
        context.signal.throwIfAborted();
      });
    } catch {
      context.signal.throwIfAborted();
      throw new ChefError(
        `OpenAPI ${target.backend.from}: не удалось получить схему или сгенерировать код; проверьте доступность и корректность схемы`,
        1,
      );
    }

    context.logger.info(
      `OpenAPI ${target.backend.from}: файлы сохранены в ${relative(context.root, target.output)}`,
    );
  }
}
