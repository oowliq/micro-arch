import { Command } from "commander";
import { ChefError } from "@micro-chef/core";
import { commandLineError, localizeHelp } from "../application/localization";

export interface CreateOptions {
  directory: string;
  repository?: string;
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
    .option("--template <id>", "Каталог шаблона в репозитории")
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
  const seen = new Set<string>();

  for (const option of parser.options) {
    if (option.name() === "set") {
      continue;
    }
    parser.on(`option:${option.name()}`, () => {
      if (seen.has(option.name())) {
        throw new ChefError(`Параметр указан повторно --${option.name()}`);
      }
      seen.add(option.name());
    });
  }
  return parser;
}

export function createHelp(): string {
  return localizeHelp(
    `${createParser().helpInformation()}\nРепозиторий: --repository → CHEF_TEMPLATES_REPOSITORY → встроенный адрес.\nДоступ к API: GL_TOKEN из окружения. --root задаёт базовый каталог.\n`,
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
