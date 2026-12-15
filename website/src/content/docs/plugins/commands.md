---
title: Команды и параметры
description: CommandDefinition, ленивые handlers, типы options, aliases и правила разбора аргументов.
sidebar:
  order: 2
---

Команда объявляется в `setup` через `api.commands.register`. Описание остаётся лёгким: имя, aliases, help, options и `load`, возвращающий модуль с асинхронной функцией `run`. Проектный CLI сам связывает объявление с парсером и командной сессией.

## Типизированное объявление

```ts
import {
  definePlugin,
  type CommandContext,
  type OptionDefinitions,
  type Options,
  type ResolvedChefConfig,
} from "@micro-chef/cli";

const reportOptions = {
  format: { type: "string", default: "text", description: "Формат отчёта" },
  limit: { type: "number", default: 10, description: "Количество строк" },
  verbose: { type: "boolean", description: "Подробный вывод" },
  "output-file": { type: "string", required: true, description: "Файл отчёта" },
} as const satisfies OptionDefinitions;

type ReportOptions = Options<typeof reportOptions>;

async function run(
  context: CommandContext<ResolvedChefConfig>,
  options: ReportOptions,
) {
  context.logger.info(`Формат: ${options.format}`);
  context.logger.info(`Файл: ${options["output-file"]}`);
  context.logger.info(`Бекендов: ${context.config.backends.length}`);
}

export const reportPlugin = definePlugin({
  id: "example:report",
  apiVersion: 1,
  setup(api) {
    api.commands.register<typeof reportOptions, ResolvedChefConfig>({
      name: "report",
      aliases: ["inspect-report"],
      description: "Показать параметры будущего отчёта",
      options: reportOptions,
      load: async () => ({ run }),
    });
  },
});
```

Этот пример только выводит параметры; он не создаёт файл отчёта. В реальной команде вынесите тяжёлую реализацию `run` в отдельный модуль и возвращайте `import('./report-command')`. `load` должен вернуть объект с `run`, а не просто default export функции.

## Имена и aliases

Имена команд и aliases соответствуют `^[a-z][a-z0-9:-]*$`: допустимы строчные буквы, цифры после первого символа, двоеточие и дефис. `report:json` допустимо, `Report` и `report_json` — нет. `help` и `version` запрещены как пользовательские команды. CLI также резервирует `create`, `types`, `build`, `dev`, `preview` за своими владельцами.

Каждый alias занимает такое же место в registry, как основное имя. Конфликт alias с существующим именем — ошибка с указанием владельцев. Повтор внутри собственного массива aliases тоже ошибка. Регистрация атомарна: при конфликте ни одно имя этого объявления не публикуется частично.

В `context.command` сохраняется использованное имя из командной строки, включая alias. Если hook проверяет строго `context.command === 'report'`, он не сработает для `inspect-report`; учитывайте aliases явно. По той же причине автоматически выводимый режим `development` связан именно с именем `dev`, а не с произвольной командой, запускающей сервер.

## OptionDefinition

| Поле          | Тип и назначение                                |
| ------------- | ----------------------------------------------- |
| `type`        | Обязательное `string`, `number` или `boolean`   |
| `description` | Необязательный текст справки                    |
| `required`    | Требует итогового значения                      |
| `default`     | Значение по умолчанию того же примитивного типа |

Ключи options соответствуют `^[a-z][a-z0-9-]*$`. Ключи глобальных флагов `root`, `config`, `mode`, `target`, `help`, `version`, `debug`, `project` зарезервированы. Ключ с дефисом сохраняется дословно: `output-file` читается через `options['output-file']`, преобразования в `outputFile` нет.

`Options<D>` выводит значения по declaration. Опция с `required: true` или `default` имеет обязательный тип. Остальные получают `undefined`: необъявленный boolean не превращается автоматически в `false`. Поэтому используйте `default: false`, если handler нужен стабильный boolean.

Парсер поддерживает примитивные значения, но не встроенные enum, массивы, вложенные объекты, позиционные аргументы или короткие aliases отдельных options. Проверку допустимого формата строки и диапазона числа выполняйте в handler. Например, `type: 'number'` допускает конечное дробное число; требование положительного целого лимита — задача вашей команды.

## Синтаксис командной строки

```sh
pnpm exec chef report --output-file report.txt
pnpm exec chef report --output-file=report.txt --limit 25
pnpm exec chef report --output-file report.txt --verbose
pnpm exec chef report --output-file report.txt --verbose=false
pnpm exec chef report --output-file report.txt --no-verbose
```

Строка и число требуют значение. Число преобразуется через `Number` и должно быть конечным; пустое значение, `NaN` и бесконечность отвергаются. Boolean поддерживает флаг без значения, явные `true`/`false` и автоматически создаваемое отрицание `--no-<name>`.

Если вы явно объявили опцию `no-cache`, она сохраняет собственное буквальное имя. Она не станет отрицанием отдельно объявленного `cache`. Автоматическое отрицание для `cache` не добавляется, если имя `no-cache` уже занято объявлением. Избегайте такого сочетания без необходимости: пользователю сложнее предсказать семантику.

Повторные параметры запрещены, включая пару `--verbose --no-verbose`. Неизвестный параметр и лишний позиционный аргумент отклоняются. `--help` отображает описание без проверки обязательных command options и без вызова handler, но с загрузкой проектной конфигурации.

## CommandContext

| Поле                  | Значение                                              |
| --------------------- | ----------------------------------------------------- |
| `root`                | Абсолютный корень выбранного проекта                  |
| `configFile`          | Необязательный путь конфигурации; CLI задаёт его      |
| `command`             | Имя/alias вызванной команды                           |
| `mode`                | Выбранный режим                                       |
| `app`                 | Readonly `{ scope, name }`                            |
| `config`              | Готовая readonly конфигурация выбранного generic-типа |
| `signal`              | Сигнал отмены текущего запуска                        |
| `logger`              | Logger с контекстом приложения                        |
| `onDispose(callback)` | Регистрация синхронного или async cleanup             |

Публичный Core-контракт `CommandContext` не объявляет `target`. Для логики, которой target нужен при подготовке настроек, используйте `ChefConfigContext` или `ChefConfigTransformContext`; backend-тип `BuildContext` отдельно содержит необязательный target.

Options передаются вторым аргументом handler и заморожены. Они не становятся частью `config` автоматически. Встроенный CLI накладывает адрес/output overrides только для команд `chef:rsbuild`; ваш `--port` остаётся значением options, пока вы сами не используете его.

## Ошибки и длительные команды

Ожидаемую ошибку оформляйте `throw new ChefError('Понятное сообщение')`. Для асинхронных операций передавайте `context.signal`. Команда должна возвращать Promise, завершающийся вместе с её работой: если запустить сервер и немедленно вернуть `void`, сессия сразу перейдёт к `afterCommand` и cleanup.

У долгоживущей команды должны быть явное ожидание отмены и закрытие ресурсов. Для серверных провайдеров это уже организовано через `waitForServer`; общие сценарии приведены в [hooks и ресурсах](../hooks/). Не устанавливайте собственные process-level обработчики сигналов, дублирующие CLI.
