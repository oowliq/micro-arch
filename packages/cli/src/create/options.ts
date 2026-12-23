import { Command } from "commander";
import { ChefError } from "@micro-chef/core";
import { commandLineError, localizeHelp } from "../application/localization";
import { rejectRepeatedFlags } from "../application/options";

export interface CreateOptions {
  directory: string;
  repository?: string;
  templatesPath?: string;
  template?: string;
  ref?: string;
  name?: string;
  scope?: string;
  set: string[];
  skipInstall: boolean;
}

function createParser(): Command {
  const parser = new Command("chef create")
    .usage("<каталог> [параметры]")
    .description("Создать проект из шаблона GitLab и установить зависимости")
    .argument("[каталог]", "Новый каталог проекта")
    .option("--repository <url>", "URL репозитория шаблонов GitLab")
    .option(
      "--templates-path <путь>",
      "Каталог шаблонов относительно корня репозитория",
    )
    .option("--template <id>", "Имя папки шаблона в выбранном каталоге")
    .option("--ref <ref>", "Ветка, тег или SHA; по умолчанию default branch")
    .option("--name <имя>", "Имя приложения")
    .option("--scope <scope>", "Scope приложения")
    .option(
      "--set <ключ=значение>",
      "Переменная шаблона (можно повторять)",
      (value: string, previous: string[]) => [...previous, value],
      [],
    )
    .option("--skip-install", "Пропустить pnpm install", false)
    .helpOption("-h, --help", "Показать справку")
    .allowExcessArguments(false)
    .exitOverride()
    .configureOutput({ writeErr() {}, writeOut() {} });
  rejectRepeatedFlags(parser, "set");
  return parser;
}

export function createHelp(): string {
  return localizeHelp(
    `${createParser().helpInformation()}\nРепозиторий: --repository → CHEF_TEMPLATES_REPOSITORY → встроенный адрес.\nКаталог шаблонов: --templates-path → CHEF_TEMPLATES_PATH → встроенный путь.\nДоступ к API: GL_TOKEN из окружения. --root задаёт базовый каталог.\n`,
  );
}

export function parseCreateOptions(args: readonly string[]): CreateOptions {
  const parser = createParser();
  try {
    parser.parse([...args], { from: "user" });
  } catch (cause) {
    throw commandLineError(cause);
  }
  const directory = parser.args[0];
  if (!directory?.trim()) {
    throw new ChefError("Укажите новый каталог: chef create <каталог>");
  }
  return { ...parser.opts<Omit<CreateOptions, "directory">>(), directory };
}
