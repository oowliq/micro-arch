import { localizeHelp } from "./localization.js";
import { Command } from "commander";
import type { CommandDefinition } from "@micro-arch/core";
import { createCommandParser } from "./options.js";

function createHelpProgram(): Command {
  return new Command("arch")
    .helpOption("-h, --help", "Показать справку")
    .description("Micro Arch — инструменты для микрофронтендов")
    .option("--root <каталог>", "Корневой каталог проекта")
    .option("--config <файл>", "Файл конфигурации относительно root")
    .option("--mode <имя>", "Режим окружения")
    .option("--debug", "Показать подробности ошибок")
    .option("--project", "Загрузить плагины проекта для справки")
    .option("-v, --version", "Показать версию")
    .addHelpText(
      "after",
      "\nКоманды плагинов: arch help --project (исполняет конфигурацию проекта).\nПосле изменения конфигурации перезапустите Arch.",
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
    .name(`arch ${definition.name}`)
    .description(definition.description)
    .addHelpText(
      "after",
      "\nОбщие параметры: --root --config --mode --help --debug",
    )
    .helpInformation();
  return localizeHelp(help);
}

const program = createHelpProgram();
program.command("build").description("Собрать проект для production");
program.command("dev").description("Запустить сервер разработки");
program.command("preview").description("Запустить предпросмотр готовой сборки");
export const globalHelp = localizeHelp(program.helpInformation());
