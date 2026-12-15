import { typesDescription } from "./types-command";
import { localizeHelp } from "./localization";
import { Command } from "commander";
import type { CommandDefinition } from "@micro-chef/core";
import { createGlobalParser, reservedGlobalFlags } from "./bootstrap";
import { createCommandParser } from "./options";

function createHelpProgram(): Command {
  return createGlobalParser()
    .description("Micro Chef — инструменты для микрофронтендов")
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

  return localizeHelp(`${help}\nОбщие параметры: ${commandFlags}\n`);
}

const program = createHelpProgram();
const commandFlags = reservedGlobalFlags
  .filter((name) => name !== "project" && name !== "version")
  .map((name) => `--${name}`)
  .join(" ");

program.command("build").description("Собрать проект для production");
program.command("dev").description("Запустить сервер разработки");
program.command("preview").description("Запустить предпросмотр готовой сборки");
program.command("types").description(typesDescription);
export const globalHelp = localizeHelp(program.helpInformation());
