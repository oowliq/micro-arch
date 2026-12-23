import { lstat, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { ChefError, type Logger } from "@micro-chef/core";
import { defaultTemplatesPath, defaultTemplatesRepository } from "./defaults";
import { downloadTemplates } from "./repository";
import { readTemplates } from "./manifest";
import { chooseTemplate, resolveVariables } from "./variables";
import { renderTemplate } from "./render";
import { installDependencies } from "./install";
import type { CreateOptions } from "./options";
import type { ArchiveFile } from "./archive";

interface CreateContext {
  root: string;
  logger: Logger;
  signal: AbortSignal;
}

async function assertNewDirectory(directory: string): Promise<void> {
  try {
    await lstat(directory);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return;
    }
    throw error;
  }
  throw new ChefError(
    "Каталог проекта уже существует. Выберите новый каталог; существующие файлы не изменены",
  );
}

async function writeProject(
  directory: string,
  files: readonly ArchiveFile[],
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  await mkdir(dirname(directory), { recursive: true });
  // Exclusive mkdir establishes ownership; never clean up a pre-existing directory.
  await mkdir(directory);
  try {
    for (const file of files) {
      signal.throwIfAborted();
      const destination = join(directory, file.path);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, file.contents, {
        flag: "wx",
        mode: file.mode,
        signal,
      });
    }
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

export async function runCreate(
  options: CreateOptions,
  { root, logger, signal }: CreateContext,
): Promise<void> {
  const repository =
    options.repository ??
    (process.env.CHEF_TEMPLATES_REPOSITORY?.trim() ||
      defaultTemplatesRepository);
  if (!repository) {
    throw new ChefError(
      "Не задан репозиторий шаблонов. Укажите --repository или CHEF_TEMPLATES_REPOSITORY",
    );
  }
  const templatesPath =
    options.templatesPath ??
    (process.env.CHEF_TEMPLATES_PATH?.trim() || defaultTemplatesPath);
  const directory = resolve(root, options.directory);
  await assertNewDirectory(directory);
  logger.info("Загрузка шаблонов из GitLab");
  const archive = await downloadTemplates(
    repository,
    options.ref,
    process.env.GL_TOKEN ?? "",
    signal,
    templatesPath,
  );
  const templates = readTemplates(archive);
  const interactive = Boolean(
    process.stdin.isTTY && process.stdout.isTTY && !process.env.CI,
  );

  try {
    const template = await chooseTemplate(
      templates,
      options.template,
      interactive,
      signal,
    );
    const variables = await resolveVariables(
      template,
      options,
      interactive,
      signal,
    );
    const files = renderTemplate(template, variables);
    await writeProject(directory, files, signal);
  } catch (error) {
    if (error instanceof Error && error.name === "ExitPromptError") {
      throw new ChefError("Создание проекта отменено", 130);
    }
    throw error;
  }

  logger.info(`Проект создан: ${directory}`);
  if (!options.skipInstall) {
    logger.info("Установка зависимостей: pnpm install");
    await installDependencies(directory, signal);
  }
  logger.info(`Перейдите в каталог проекта: ${directory}`);
  if (options.skipInstall) {
    logger.info("Установите зависимости: pnpm install");
  }
  logger.info("Запуск проекта: pnpm dev");
}
