import { localizeHelp } from "./localization";
import { Command, Option } from "commander";
import type { CommandDefinition } from "@micro-chef/core";
import { createCommandParser } from "./options";
import { chefTargets } from "../configuration/types";

function createHelpProgram(): Command {
  return new Command("chef")
    .helpOption("-h, --help", "Показать справку")
    .description("Micro Chef — инструменты для микрофронтендов")
    .option("--root <каталог>", "Корневой каталог проекта")
    .option("--config <файл>", "Файл конфигурации относительно root")
    .option("--mode <имя>", "Режим окружения")
    .addOption(
      new Option("--target <имя>", "Назначение сборки")
        .choices(chefTargets)
        .default("standalone"),
    )
    .option("--debug", "Показать подробности ошибок")
    .option("--project", "Загрузить плагины проекта для справки")
    .option("-v, --version", "Показать версию")
    .addHelpText(
      "after",
      "\nКоманды плагинов: chef help --project (исполняет конфигурацию проекта).\nПосле изменения конфигурации перезапустите Chef.",
    )
    .addCommand(
      new Command("create").description("Создать проект из шаблона GitLab"),
    );
}

export function projectHelp(
  commands: Iterable<{ definition: CommandDefinition }>,
): string {
  const program = createHelpProgram();

  for (const definition of new Set(
    [...commands].map((command) => command.definition),
  )) {
    program.command(definition.name).description(definition.description);
  }

  return localizeHelp(program.helpInformation());
}

export function commandHelp(definition: CommandDefinition): string {
  const help = createCommandParser(definition.options)
    .name(`chef ${definition.name}`)
    .description(definition.description)
    .helpInformation();

  return localizeHelp(
    `${help}\nОбщие параметры: --root --config --mode --target --help --debug\n`,
  );
}

const program = createHelpProgram();

program.command("build").description("Собрать проект для production");
program.command("dev").description("Запустить сервер разработки");
program.command("preview").description("Запустить предпросмотр готовой сборки");
export const globalHelp = localizeHelp(program.helpInformation());
