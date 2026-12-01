import { ArchError } from "@micro-arch/core";

export function localizeHelp(help: string): string {
  return help
    .replace(/\[options\]/g, "[параметры]")
    .replace(/\[command\]/g, "[команда]")
    .replace(/display help for command/g, "Показать справку по команде")
    .replace(/<directory>/g, "<каталог>")
    .replace(/<file>/g, "<файл>")
    .replace(/<name>/g, "<имя>")
    .replace(/<value>/g, "<значение>")
    .replace(/^Usage:/gm, "Использование:")
    .replace(/^Options:/gm, "Параметры:")
    .replace(/^Commands:/gm, "Команды:")
    .replace(/^Arguments:/gm, "Аргументы:")
    .replace(/\(default: /g, "(по умолчанию: ");
}

export function commandLineError(cause: unknown): ArchError {
  if (cause instanceof ArchError) {
    return cause;
  }

  const original = cause instanceof Error ? cause.message : String(cause);
  const message = original
    .replace(/^error: /, "")
    .replace(/unknown option (.+)/, "Неизвестный параметр $1")
    .replace(/unknown command (.+)/, "Неизвестная команда $1")
    .replace(
      /required option (.+) not specified/,
      "Не указан обязательный параметр $1",
    )
    .replace(/option (.+) argument missing/, "Не задано значение параметра $1")
    .replace(/too many arguments\..*/, "Переданы лишние позиционные аргументы")
    .replace(/\(Did you mean (.+)\?\)/, "(Возможно, вы имели в виду $1?)");

  return new ArchError(`Ошибка параметров командной строки: ${message}`, 2, {
    cause,
  });
}
