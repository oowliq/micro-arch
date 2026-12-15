import { commandLineError } from "./localization";
import { Command, Option } from "commander";
import { ChefError } from "@micro-chef/core";
import { chefTargets, type ChefTarget } from "../configuration/types";
import { rejectRepeatedFlags } from "./options";

interface GlobalOptions {
  target: ChefTarget;
  root?: string;
  config?: string;
  mode?: string;
  help?: boolean;
  version?: boolean;
  debug?: boolean;
  project?: boolean;
}

const globalOptions = [
  new Option("--root <каталог>", "Корневой каталог проекта"),
  new Option("--config <файл>", "Файл конфигурации относительно root"),
  new Option("--mode <имя>", "Режим окружения"),
  new Option("--target <имя>", "Назначение сборки")
    .choices(chefTargets)
    .default("standalone"),
  new Option("--debug", "Показать этапы выполнения и подробности ошибок"),
  new Option("--project", "Загрузить плагины проекта для справки"),
  new Option("-v, --version", "Показать версию"),
  new Option("-h, --help", "Показать справку"),
];

export const reservedGlobalFlags = globalOptions.map((option) => option.name());

export function createGlobalParser(): Command {
  const parser = new Command("chef").helpOption(false);
  for (const option of globalOptions) {
    parser.addOption(option);
  }
  return parser;
}

/** Parse only globals; project-specific options remain untouched until plugin setup. */
export function bootstrap(argv: readonly string[]) {
  const parser = createGlobalParser()
    .allowUnknownOption()
    .exitOverride()
    .configureOutput({ writeErr() {}, writeOut() {} });
  rejectRepeatedFlags(parser);

  try {
    const { operands, unknown } = parser.parseOptions([...argv]);
    const remaining = [...operands, ...unknown];

    if (remaining[0] === "create") {
      for (const name of ["config", "mode", "target", "project"]) {
        if (parser.getOptionValueSource(name) === "cli") {
          throw new ChefError(
            `Параметр --${name} не используется командой create`,
          );
        }
      }
    }

    return {
      globals: parser.opts<GlobalOptions>(),
      command: remaining[0],
      args: remaining.slice(1),
    };
  } catch (cause) {
    throw commandLineError(cause);
  }
}
