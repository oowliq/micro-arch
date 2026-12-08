---
title: Создание Chef-плагина
description: Метаданные, граф зависимостей, синхронный setup и практическая структура собственного расширения.
sidebar:
  order: 1
---

Chef-плагин расширяет CLI через команды, hooks и extension points. Для простой команды достаточно двух файлов: лёгкая регистрация и лениво загружаемый handler. Плагину не нужен собственный CLI-парсер, прямой доступ к registry или импорт сборщика.

## Минимальный плагин

```ts
// tools/diagnostics/plugin.ts
import { definePlugin } from "@micro-chef/cli";

export function diagnostics() {
  return definePlugin({
    id: "example:diagnostics",
    apiVersion: 1,

    setup(api) {
      api.commands.register({
        name: "diagnostics",
        description: "Показать сведения о проекте",
        options: {
          verbose: { type: "boolean", default: false },
        },
        load: () => import("./command"),
      });
    },
  });
}
```

```ts
// tools/diagnostics/command.ts
import type { CommandContext } from "@micro-chef/cli";

export async function run(
  context: CommandContext,
  options: { verbose: boolean },
) {
  context.logger.info(`Приложение: @${context.app.scope}/${context.app.name}`);

  if (options.verbose) {
    context.logger.info(`Корень проекта: ${context.root}`);
  }
}
```

Подключите factory в конфигурацию приложения:

```ts
import { defineConfig } from "@micro-chef/cli";
import { diagnostics } from "./tools/diagnostics/plugin";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  plugins: [diagnostics()],
});
```

```sh
pnpm exec chef help --project
pnpm exec chef diagnostics --help
pnpm exec chef diagnostics --verbose
```

Такая структура соответствует примеру `examples/command-plugin`: проектная справка читает описание команды, а `command.ts` загружается только при её выполнении. Фабрика удобна для параметров и отдельного состояния экземпляра. Сам контракт не требует factory: в `plugins` можно передать готовый объект `ChefPlugin`.

## Метаданные

```ts
interface ChefPlugin {
  id: string;
  apiVersion: 1;
  requires?: readonly string[];
  before?: readonly string[];
  after?: readonly string[];
  setup(api: PluginAPI): void;
}
```

`id` должен быть непустой строкой и уникальным среди подключённых плагинов. Используйте пространство имён, например `example:diagnostics`; не занимайте имена встроенных плагинов. `apiVersion` сейчас поддерживает только литерал `1`. `definePlugin` сохраняет переданный объект и помогает проверить типы, но не регистрирует его самостоятельно и не запускает setup.

`requires` одновременно требует наличия плагина и ставит его раньше текущего. `after` задаёт порядок только если указанный плагин существует. `before` аналогично ставит текущий плагин перед существующим адресатом. Отсутствие необязательной связи не является ошибкой.

```ts
import { definePlugin } from "@micro-chef/cli";

export const auditPlugin = definePlugin({
  id: "example:audit",
  apiVersion: 1,
  requires: ["chef:rsbuild"],
  after: ["chef:federation"],

  setup(api) {
    api.hooks.register("beforeCommand", (context) => {
      context.logger.info(`Подготовлена команда ${context.command}`);
    });
  },
});
```

В примере без `chef:rsbuild` запуск завершится ошибкой. Без `chef:federation` плагин продолжит работать. Цикл вида A after B, B after A отклоняется до setup. Независимые узлы обрабатываются в стабильном порядке конфигурации, но зависимость может переместить плагин относительно соседей.

Не подключайте одну factory дважды, ожидая два независимых экземпляра с одинаковым `id`: это конфликт. Для нескольких настроек одного расширения обычно достаточно единственного экземпляра с массивом параметров.

## Что доступно в setup

`PluginAPI` содержит три раздела:

| API                                             | Действие                                               |
| ----------------------------------------------- | ------------------------------------------------------ |
| `api.commands.register(definition)`             | Объявить команду и её lazy loader                      |
| `api.hooks.register(name, hook)`                | Подписаться на общий command lifecycle                 |
| `api.extensions.contribute(point, contributor)` | Добавить преобразование в именованную точку            |
| `api.extensions.apply(point, value, context)`   | Выполнить цепочку после завершения setup всех плагинов |

Setup должен закончиться синхронно. `async setup` возвращает Promise даже без `await` и будет отвергнут. Не выполняйте в setup сетевые запросы, генерацию или открытие сервера. Для асинхронной подготовки данных конфигурации есть [transformers](../../reference/transformers/); для подготовки команды — [hooks](../hooks/); для работы сборщика — [contributors](../extensions/).

Регистрации после setup запрещены. Сохранить `api.extensions` в замыкании handler допустимо, чтобы позднее вызвать `apply`; позднее добавлять новые команды или hooks нельзя. Это делает набор команд полностью определённым до разбора их аргументов.

## Контекст и состояние

Setup не получает `root`, итоговый config или logger команды. Эти значения берутся из `CommandContext` внутри handler/hook/contributor. Не пытайтесь захватить итоговый `process.cwd()` в factory: пользователь может запустить CLI с другим `--root`.

Для конфигурации конкретного плагина используйте параметры factory. Верхнеуровневая схема Chef строгая; произвольное поле вроде `myPlugin` в `chef.config.ts` не становится автоматически доступным всем расширениям. Общие метаданные приложения и backend можно хранить в предусмотренных `attributes`, а типизированные специальные настройки передавать вашему плагину напрямую.

Если handler использует весь Chef-конфиг, задайте `CommandContext<ResolvedChefConfig>`. Если нужны только имя приложения и логгер, оставьте `CommandContext` без generic. Core намеренно не навязывает знание схемы CLI; инфраструктурный плагин может описать минимальный структурный контракт своих данных.

Для ресурсов используйте `context.onDispose`. Для вывода используйте `context.logger`: он сохраняет имя приложения, debug-режим и production JSON. Не публикуйте весь config/env в диагностике. Обычная ошибка плагина должна объяснять, какое действие не удалось; ожидаемую пользовательскую ошибку можно оформить через `ChefError` с явным кодом завершения.

## Проверка своего плагина

Проверяйте отдельно регистрацию и выполнение. Для регистрации Core экспортирует `createRegistry`: можно вызвать `plugin.setup(registry.api(plugin.id))`, проверить команды и закрыть реестр через `seal()`. Однако такой прямой вызов не повторяет проверку графа CLI — `resolvePlugins` и проверка синхронности setup являются отдельными стадиями.

Практические сценарии проверки: глобальный help не импортирует проект, проектный help видит команду и не вызывает её loader, некорректные options не запускают handler, ошибка частично выполненной команды освобождает ресурсы, отменённый signal останавливает сетевую работу. Проверяйте нужное поведение, а не только наличие объектов в registry.

Контракт команды разобран в [командах и параметрах](../commands/), а последовательность hooks и cleanup — в [hooks и ресурсах](../hooks/).
