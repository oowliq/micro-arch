---
title: Extension points и ServerProvider
description: Типизированные цепочки contributors, интеграция Rsbuild и контракт собственного серверного провайдера.
sidebar:
  order: 4
---

Extension point — именованный контракт преобразования значения. Плагин-владелец решает, когда вызвать цепочку и какое начальное значение передать; contributors других плагинов последовательно получают результат предыдущего. Core обеспечивает порядок и диагностику, а смысл значения определяет владелец точки.

## Общий контракт

```ts
interface ExtensionPoint<T, C = unknown> {
  readonly id: string;
}

type Contributor<T, C> = (value: T, context: C) => T | Promise<T>;

interface ExtensionExecutor {
  apply<T, C>(point: ExtensionPoint<T, C>, value: T, context: C): Promise<T>;
}
```

Точку создают `extensionPoint<T, C>('example:report:lines')`. Типы помогают проверить contributors, но runtime-сопоставление идёт по строковому `id`. Не создавайте разные несовместимые контракты с одинаковым id: Core не валидирует форму каждого значения автоматически.

Во время setup вызывается `contribute`, а `apply` разрешён только после закрытия регистрации всех плагинов. Выполнение последовательно; contributor обязан вернуть следующее значение, даже если изменял объект на месте. Возврат `undefined` не означает «сохранить прежнее», в отличие от `rsbuild.configure`.

## Собственная точка расширения

```ts
// tools/report/point.ts
import { extensionPoint, type CommandContext } from "@micro-chef/cli";

export const reportLinesPoint = extensionPoint<string[], CommandContext>(
  "example:report:lines",
);
```

```ts
// tools/report/plugin.ts
import { definePlugin } from "@micro-chef/cli";
import { reportLinesPoint } from "./point";

export const reportPlugin = definePlugin({
  id: "example:report",
  apiVersion: 1,
  setup(api) {
    api.commands.register({
      name: "report",
      description: "Показать расширяемый отчёт",
      options: {},
      load: async () => ({
        async run(context) {
          const lines = await api.extensions.apply(
            reportLinesPoint,
            [],
            context,
          );

          for (const line of lines) {
            context.logger.info(line);
          }
        },
      }),
    });
  },
});
```

```ts
// tools/report/application-line.ts
import { definePlugin } from "@micro-chef/cli";
import { reportLinesPoint } from "./point";

export const applicationLine = definePlugin({
  id: "example:application-line",
  apiVersion: 1,
  requires: ["example:report"],
  setup(api) {
    api.extensions.contribute(reportLinesPoint, (lines, context) => [
      ...lines,
      `Приложение: @${context.app.scope}/${context.app.name}`,
    ]);
  },
});
```

Подключите оба объекта в `plugins`. Владелец не знает, какие contributors добавят строки, а contributor явно требует владельца. Сложные модули можно импортировать внутри contributor или loader, сохранив проектную справку лёгкой.

## `rsbuildConfigPoint`

`@micro-chef/plugin-rsbuild` экспортирует `rsbuildConfigPoint` с id `chef:rsbuild:config`. Значение — `RsbuildConfig`; контекст — `ContributionContext`. Точка вызывается в build/dev после отображения ChefConfig в базовый Rsbuild-конфиг и до пользовательского `rsbuild.configure`. В preview она не применяется.

```ts
import { definePlugin } from "@micro-chef/cli";
import { rsbuildConfigPoint } from "@micro-chef/plugin-rsbuild";

export const buildLabelPlugin = definePlugin({
  id: "example:build-label",
  apiVersion: 1,
  requires: ["chef:rsbuild"],
  setup(api) {
    api.extensions.contribute(rsbuildConfigPoint, (config, context) => {
      context.logger.info(`Готовим сборщик для ${context.app.name}`);
      return config;
    });
  },
});
```

`ContributionContext` расширяет `CommandContext<BuildConfig>` и добавляет:

| Метод/поле                               | Назначение                                                                             |
| ---------------------------------------- | -------------------------------------------------------------------------------------- |
| `proxyRemotes`                           | `true` при build с явным `--proxy-remotes`; dev определяется отдельно по `command`     |
| `addRemote(remote)`                      | Добавить `{ name, entry }` в данные подключений и сводки                               |
| `addResourceProxy(proxy)`                | Передать провайдеру маршрут ресурса/сервера remote                                     |
| `protectPlugin(plugin, validateNative?)` | Защитить экземпляр Rsbuild-плагина и при необходимости проверить native Rspack configs |

`protectPlugin` сам не вставляет плагин в `config.plugins`: contributor должен добавить тот же экземпляр. После `configure` Micro Chef проверяет, что по его имени есть ровно один плагин и это именно защищённый объект. Native validator выполняется перед созданием compiler. Так управляемая федерация сохраняет свои инварианты даже при последующих настройках.

`configure` может менять технические настройки, но не защищённый root/mode, `strictPort`, явно заданные CLI port/host или корневой output. Проверки повторяются после native hooks. Внутренние пути asset остаются настраиваемыми, если не конфликтуют с серверными артефактами.

## `serverProviderPoint`

`@micro-chef/server` экспортирует точку `chef:server:provider` со значением `readonly ServerProvider[]` и контекстом `void`. Contributor обычно добавляет один provider. Перед build/dev/preview `resolveServerProvider` применяет точку к пустому массиву и требует ровно один результат.

```ts
import { definePlugin } from "@micro-chef/cli";
import { serverProviderPoint, type ServerProvider } from "@micro-chef/server";

export function withServerProvider(provider: ServerProvider) {
  return definePlugin({
    id: "example:server-provider",
    apiVersion: 1,
    setup(api) {
      api.extensions.contribute(serverProviderPoint, (providers) => [
        ...providers,
        provider,
      ]);
    },
  });
}
```

Это регистрационная обёртка для уже реализованного provider. Если добавить её поверх стандартного Elysia-провайдера, получится два провайдера и запуск завершится ошибкой. Для замены соберите явный пресет с `createRsbuildPlugin()` и нужным серверным плагином; federation при необходимости подключается отдельно. Не используйте замену provider ради одного API-маршрута — для этого предназначен [defineServer](../../server/modules/).

## Контракт провайдера

```ts
interface ServerProvider {
  readonly id: string;
  readonly reservedOutputPaths?: readonly string[];
  resolveBuildInputs?(
    root: string,
    server: ServerConfiguration,
  ): Promise<readonly string[]>;
  build(input: ServerBuildInput): Promise<void>;
  startDev(input: ServerDevelopmentInput): Promise<ServerHandle>;
  preview(input: ServerPreviewInput): Promise<ServerHandle>;
}

interface ServerHandle {
  close(): Promise<void>;
  onError?(listener: (error: Error) => void): () => void;
}
```

`reservedOutputPaths` содержит относительные пути внутри output, принадлежащие провайдеру. Frontend assets не должны пересекаться с ними. Elysia резервирует свой серверный каталог; альтернативный провайдер должен явно описать собственные артефакты.

В `resolveBuildInputs` провайдер может вернуть пути к исходным файлам сервера. Сборщик проверит их до очистки output и передаст в `build` через `input.inputFiles`. Для раздачи статики используйте `input.publicAssets`. Это список относительных путей текущей сборки, включая файлы из `public/`. При отключённой очистке каталог может содержать и старые артефакты.

`build` также получает `root`, `configFile`, `outputDirectory` и `settings`. Settings содержит адрес, `base`, `mode`, CORS origins, заголовки, CSP, `backends`, JSON options, modules, remote/resource proxy metadata, immutable assets и описание runtime config. Поля `application`, `target`, `logLevel`, `silent` помогают сохранить серверный контекст запуска. Провайдер отвечает за формат артефакта, разрешение своих серверных модулей и production bootstrap.

`startDev` получает `root`, `server`, серверный `context`, `bridge`, `websocketPath` и дополнительные `base`, `backends`, `resourceProxies`, `csp`. `ServerContext` содержит команду `dev`, target, режим, logger, logLevel и JSON options. Отдельный `DevelopmentBridge` не требует импорта Rsbuild:

```ts
interface DevelopmentBridge {
  middlewares(
    request: IncomingMessage,
    response: ServerResponse,
    next: (error?: unknown) => void,
  ): void;
  connectWebSocket(options: { server: Server }): void;
  afterListen(): Promise<void>;
}
```

Провайдер монтирует middleware, подключает WebSocket к своему HTTP-серверу и уведомляет bridge после начала прослушивания. Он возвращает handle только после успешного старта; при частичной ошибке сам освобождает ресурсы, которые ещё не переданы вызывающему коду.

`preview` получает `signal`, `outputDirectory`, `overrides`. Overrides допускает `host`, `port`, `command: 'preview' | 'start'` и logger. В стандартном пути CLI передаёт только явно заданные адресные flags, поэтому готовый артефакт сохраняет свои build-time defaults.

`close()` закрывает ресурсы провайдера. `onError` сообщает об ошибках после старта и возвращает функцию отписки. `waitForServer(context, handle)` ожидает abort/error и регистрирует отписки, но само закрытие handle должен зарегистрировать вызывающий код. Встроенные команды делают это через `onDispose`.

## Диагностика contributors

При ошибке contributor Chef указывает id точки и владельца. Для `ChefError` сохраняются сообщение и exitCode. Остальные ошибки получают общий текст расширения и код 1. Исходная цепочка `cause` скрыта даже с `--debug`. Не включайте секреты в пользовательские сообщения. Если точка принимает внешние данные, её владелец должен отдельно проверить результат во время исполнения.
