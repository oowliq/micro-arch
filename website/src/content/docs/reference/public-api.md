---
title: Публичный API пакетов
description: Точки входа, helpers, типы конфигурации, Core API, серверные контракты и браузерные функции.
sidebar:
  order: 6
---

Основная точка входа приложения — `@micro-chef/cli`. Она объединяет определение конфигурации, базовый plugin API и типы общих настроек. Более низкоуровневые пакеты используются, когда расширение работает с конкретным backend или управляет lifecycle самостоятельно. Браузерный код импортирует только `@micro-chef/runtime`, а серверные модули — `@micro-chef/cli/server`.

Наличие символа в исходном `.ts` ещё не означает публичный импорт: ориентируйтесь на package exports и экспорт выбранной точки входа. Прямые импорты `@micro-chef/cli/src/...` или `@micro-chef/plugin-rsbuild/dist/...` не являются контрактом приложения.

## `@micro-chef/cli`

### Определение конфигурации

| Экспорт                         | Назначение                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------- |
| `defineConfig(configuration)`   | Сохраняет тип объекта или callback конфигурации                                             |
| `definePreset(preset)`          | Сохраняет тип пресета                                                                       |
| `createDefaultPreset(config?)`  | Создаёт стандартный набор Rsbuild, Elysia, Federation; аргумент допускает поле `federation` |
| `ChefConfig`                    | Пользовательская конфигурация с `preset` и `configTransformers`                             |
| `ChefConfigValues`              | Настройки композиции без управления preset/extends                                          |
| `ChefPreset`                    | Настройки, необязательный `extends` и transformers                                          |
| `ChefConfigExport`              | Объект либо sync/async callback, возвращающий `ChefConfig`                                  |
| `ResolvedChefConfig`            | Итоговая конфигурация команды с абсолютными entry/output и defaults                         |
| `ChefTarget`                    | `'standalone' \| 'kubernetes'`                                                              |
| `ChefConfigContext`             | `root`, `command`, `mode`, `target` для callback-конфигурации                               |
| `ChefConfigTransformContext`    | Config context плюс `configFile`, `signal`, `logger`                                        |
| `ChefConfigTransformer`         | Sync/async преобразование `ChefConfigValues`                                                |
| `EnvLoader`, `EnvLoaderContext` | Контракт default export `chef.env.ts` и его контекста                                       |

Helpers `defineConfig` и `definePreset` не выполняют resolve и не валидируют данные в момент вызова. Runtime-проверка выполняется pipeline CLI после загрузки. Поэтому успешное редактирование TypeScript не заменяет проверку запуска, особенно если значения получены из JSON или внешнего сервиса.

```ts
import { defineConfig, type ChefConfigTransformer } from "@micro-chef/cli";

const attachMode: ChefConfigTransformer = (config, context) => ({
  ...config,
  app: {
    ...config.app,
    attributes: { ...config.app?.attributes, mode: context.mode },
  },
});

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  configTransformers: [attachMode],
});
```

Подробные поля и правила композиции: [конфигурация](../configuration/), [пресеты](../presets/), [трансформеры](../transformers/).

### Plugin API и логирование

Фасад реэкспортирует функции `definePlugin`, `extensionPoint`, `createChefLogger`, класс `ChefError` и типы `ChefPlugin`, `PluginAPI`, `CommandContext`, `CommandDefinition`, `OptionDefinitions`, `Options`, `Logger`, `LogFields`, `LoggerOptions`, `ChefLogger`.

Типы более узких Core-контрактов — например, `ExtensionPoint`, `Contributor`, `Hook`, `HookName`, `OptionDefinition`, `CommandHandler` — импортируйте из `@micro-chef/core`. Они не все реэкспортируются фасадом CLI.

`ChefError(message, exitCode = 2, options?)` наследует `Error`, поддерживает стандартный `cause` и хранит `exitCode`. Используйте его для ожидаемой диагностики пользователя; не помещайте в message конфиг, секретный URL или тело ответа.

`Logger` гарантирует `info`, `warn`, `error`; `debug`, `success`, `raw`, `child` необязательны, чтобы пользовательская реализация могла быть минимальной. `ChefLogger`, возвращённый `createChefLogger`, предоставляет все эти методы. Поэтому с generic logger вызывайте `context.logger.debug?.(...)`, а обычный `info(...)` — напрямую.

`createChefLogger` принимает `scope`, `service`, `debug`, `color`, пользовательские функции `stdout` и `stderr`. `LogFields` — плоская карта примитивов и Error; поле `error` обрабатывается отдельно. Для вывода из команды предпочтителен уже переданный logger. Создание другого экземпляра оправдано в самостоятельном инструменте или тесте. См. [логи](../../operations/logging/).

### Общие серверные типы

CLI также реэкспортирует `BackendProxy`, `ServerHeaders`, `RuntimeConfigBindings`, `CspOptions`, `CspDirectives`, `SecurityOptions`. Это удобные типы конфигурации, а не реализация HTTP-сервера. `ServerProvider` и связанные lifecycle-типы берутся из `@micro-chef/server`.

## `@micro-chef/cli/server`

Отдельная точка входа экспортирует `defineServer`, `ServerModule`, `ServerContext`, `ServerOptionsData`, `ServerValue`. `defineServer` принимает объект с необязательными `setup` и `routes`; он сохраняет описание Elysia-модуля.

```ts
import { defineServer } from "@micro-chef/cli/server";

export default defineServer({
  routes(app, context) {
    return app.get("/api/status", () => ({ mode: context.mode }));
  },
});
```

Это серверный API на Elysia: тип `app` не является нейтральным `ServerProvider`. `setup` работает на общем сервере, `routes` получает изолированное приложение для монтирования. Подробный порядок нескольких модулей и `basePath` — в [серверных модулях](../../server/modules/).

## `@micro-chef/core`

Core экспортирует весь общий plugin/session контракт:

| Группа       | Экспорты                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------- |
| Плагины      | `definePlugin`, `resolvePlugins`, `ChefPlugin`, `PluginAPI`                                                    |
| Registry     | `createRegistry`, `Registry`                                                                                   |
| Команды      | `CommandDefinition`, `CommandHandler`, `OptionDefinition`, `OptionDefinitions`, `Options`, `globalFlags`       |
| Расширения   | `extensionPoint`, `ExtensionPoint`, `Contributor`, `ExtensionExecutor`                                         |
| Hooks        | `HookName`, `Hook`                                                                                             |
| Сессия       | `createSession`, `CommandContext`, `SessionInput`                                                              |
| Конфигурация | `loadConfig`, `ConfigContext`, `ConfigLoader`                                                                  |
| Ошибки       | `ChefError`                                                                                                    |
| Логи         | `createChefLogger`, `supportsLogColor`, `Logger`, `ChefLogger`, `LoggerOptions`, `LogFields`, `captureConsole` |

`resolvePlugins(plugins)` проверяет метаданные и возвращает стабильный топологический порядок. Он не вызывает setup. `createRegistry(reservedCommandOwners?, additionalReservedFlags?)` создаёт реестр команд, hooks и contributions. Второй аргумент дополняет зарезервированные имена из `globalFlags`. Передавайте имена без `--`. Метод `api(owner)` выдаёт ограниченный интерфейс плагина, `seal()` завершает регистрацию. В обычном проекте реестр создаёт CLI.

`createSession(input)` получает root/config/mode/app/signal/logger/registry, возвращает `context`, `execute(handler)` и `dispose()`. Execute вызывает hooks и гарантирует LIFO cleanup. Сессия не парсит аргументы, не загружает конфиг и не управляет process signals. Если вы строите отдельный runner поверх Core, эти обязанности остаются у runner.

`loadConfig(path, context)` импортирует default export и вызывает его, если это функция. `ConfigLoader<TInput, TResolved>` описывает пару `load`/`resolve`; это не полная схема ChefConfig. Generic Core `ConfigContext` содержит root, command, mode; расширенный CLI context добавляет target.

`captureConsole(logger)` возвращает функцию восстановления и обслуживает общий перехват console.log/info/warn/error/debug. В обычных плагинах не создавайте дополнительные глобальные подмены: CLI уже владеет этим lifecycle. Прямые stdout/stderr этим механизмом не перехватываются.

## `@micro-chef/plugin-rsbuild`

Пакет экспортирует `createRsbuildPlugin()`, `rsbuildPluginId`, `rsbuildConfigPoint`, `validateOutputDirectory` и типы `RsbuildOptions`, `BuildConfig`, `BuildContext`, `ContributionContext`, `NativeValidator`, `RsbuildConfig`.

`createRsbuildPlugin()` не принимает registry или mutable overrides. Его setup регистрирует build/dev/preview, а доступ к extension executor сохраняется в замыкании. `RsbuildOptions` сейчас содержит `configure(config, context)`, допускающий `undefined`, объект или Promise: при `undefined` сохраняется изменённый входной объект, при возврате объекта он становится следующим конфигом.

`BuildConfig` описывает настройки, необходимые backend, без federation-схемы. `BuildContext` добавляет к контексту команды `extensions`, `overrides` и необязательный `target`. `ContributionContext` добавляет proxy/remote регистрацию и защиту управляемых плагинов. Подробности и ограничения — в [extension points](../../plugins/extensions/).

`validateOutputDirectory(root, directory, entry?)` проверяет допустимость каталога вывода относительно проекта и entry. Экспорт нужен инфраструктурной интеграции; он не создаёт каталог и не выполняет сборку. `composeConfig`, `createBackend` и отдельные command handlers не экспортируются корневой точкой пакета.

## `@micro-chef/server`

До очистки каталога сборки провайдер может объявить исходники в `resolveBuildInputs(root, server)`. Метод `build(input)` получает эти пути в `input.inputFiles` и список публичных файлов текущей сборки в `input.publicAssets`. Пути публичных файлов отсчитываются от `input.outputDirectory`.

Главные типы: `ServerProvider`, `ServerHandle`, `DevelopmentBridge`, `ServerBuildInput`, `ServerBuildSettings`, `ServerDevelopmentInput`, `ServerPreviewInput`, `ProductionOverrides`, `ServerAddress`, `ServerOptions`, `ServerConfiguration`, `ServerContext`, `ServerOptionsData`, `ServerValue`, `ServerLogLevel`, `BackendProxy`, `ResourceProxy`, `RemoteConnection`.

Помимо типов, пакет предоставляет следующие группы значений:

| Группа          | Экспорты                                                                                                                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Провайдер       | `serverProviderPoint`, `resolveServerProvider`, `waitForServer`                                                                                                                                            |
| Backend/options | `backendsSchema`, `normalizeBackends`, `serverOptionsSchema`, `normalizeServerOptions`                                                                                                                     |
| Заголовки       | `serverHeadersSchema`, `responseHeadersSchema`, тип `ServerHeaders`, `forwardingHeaders`                                                                                                                   |
| Proxy           | `createResourceProxyHandler`                                                                                                                                                                               |
| CSP             | `cspSchema`, `createCspHeader`, типы `CspOptions`, `CspDirectives`, `CspHeader`, `SecurityOptions`                                                                                                         |
| Runtime config  | `runtimeConfigSchema`, `runtimeConfigPlaceholder`, `findRuntimeConfigSlot`, `serializeRuntimeConfig`, `normalizeRuntimeConfig`, `readRuntimeConfig`, типы `RuntimeConfigBindings`, `RuntimeConfigSettings` |
| Сводки          | `formatCommandSummary`, `formatDestination`, `formatTable`, тип `CommandSummary`                                                                                                                           |
| HTTP-логи       | `filterServerLogger`, `requestLogFields`, `recordRequestError`, `logResponse`                                                                                                                              |

Большая часть этих функций предназначена автору провайдера и встроенным адаптерам. Приложение обычно задаёт `backends`, `server`, `security` и `runtimeConfig` в конфигурации, а не вызывает нормализацию вручную. Наличие низкоуровневого экспорта не означает, что требуется собрать собственную параллельную инфраструктуру поверх стандартного сервера.

Server options — JSON-совместимые данные: строки, числа, boolean, null, массивы и объекты этих значений. Функции и экземпляры сервисов не проходят этот контракт. Выполняемый серверный код располагается в modules, а options передают ему декларативные значения. См. [сервер](../../server/modules/) и [runtime config](../../deployment/runtime-config/).

## `@micro-chef/plugin-elysia`

Корневая точка экспортирует `createElysiaPlugin`, `normalizeBackends` и типы `BackendProxy`, `ServerOptions`, `ServerContext`, `ServerConfiguration`.

Дополнительные package entry points:

| Путь                                   | Значения                                                                                                       |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `@micro-chef/plugin-elysia/server`     | `defineServer` и типы `ServerModule`, `ServerContext`, `ServerOptionsData`, `ServerValue`                      |
| `@micro-chef/plugin-elysia/dev`        | `startDevelopmentServer`, `startDevelopment`                                                                   |
| `@micro-chef/plugin-elysia/proxy`      | `installRequestProxy`, `installBackendTargetResolver`, `createBackendTransport`, `createBackendWebSocketProxy` |
| `@micro-chef/plugin-elysia/build`      | `buildProduction`                                                                                              |
| `@micro-chef/plugin-elysia/production` | `startProduction`, `runStandalone`, тип `ProductionOverrides`                                                  |

Dev/build/production entry points обслуживают реализацию провайдера и серверный артефакт. Прикладной код обычно не вызывает их напрямую: фабрика `createElysiaPlugin` обеспечивает правильную ленивую загрузку и сборку входных параметров. Для конфигурации модуля предпочтителен фасад `@micro-chef/cli/server`.

## Federation и OpenAPI

`@micro-chef/plugin-module-federation` экспортирует `createFederationPlugin`, `federationPluginId` и типы `FederationOptions`, `FederationRemote`. Фабрика принимает объект FederationOptions либо функцию `(config: BuildConfig) => FederationOptions`. Она регистрирует `chef:federation`, требует `chef:rsbuild`, добавляет этап `mf` в `chef types` и Rsbuild contributor. В обычном проекте достаточно поля `federation`. Стандартный пресет вызывает фабрику сам. См. [Module Federation](../../federation/overview/).

`@micro-chef/plugin-openapi` экспортирует только `createOpenApiPlugin` и `OpenApiOptions`. Внутренние `generateOpenApi`, `detectGenerators`, Kubb adapter и output helpers не входят в корневой API. Пользователь управляет генерацией через подключённый плагин и команду `openapi`. См. [полное руководство](../../plugins/openapi/).

## `@micro-chef/cli/client`

Точка входа для [типов изображений](../../guides/environment/#импорт-изображений).
Используйте `/// <reference types="@micro-chef/cli/client" />` в начале
`src/env.d.ts`. JavaScript-модуля у этого пути нет.

## `@micro-chef/transformer-override-url`

Функция `overrideUrls` подключается через `configTransformers`. Она подставляет
[адреса бэкендов и remotes из окружения](../transformers/#подмена-адресов-из-окружения)
по `attributes.name`.

## `@micro-chef/plugin-env-types`

Фабрика `createEnvTypesPlugin()` создаёт Chef-плагин `chef:env-types`.
При запуске dev/build/types он подключает `@micro-chef/cli/client`. При наличии
`.env.example` также генерирует [типы переменных окружения](../../guides/environment/#типы-переменных-окружения).

## `@micro-chef/plugin-kubernetes-entry-point`

Фабрика `createKubernetesEntryPointPlugin()` создаёт Chef-плагин с id
`chef:kubernetes-entry-point`. Он требует `chef:rsbuild` и удаляет корневой
`index.html` после успешной сборки в режиме `prod` для `kubernetes`.
[Подключение и исключения](../../plugins/kubernetes-entry-point/).

## `@micro-chef/runtime`

Браузерная точка входа содержит три функции и тип:

```ts
import {
  appUrl,
  deploymentPath,
  getRuntimeConfig,
  type RuntimeConfig,
} from "@micro-chef/runtime";

const configuration: RuntimeConfig = getRuntimeConfig();
const api = appUrl("/api/catalog");
const sharedPath = deploymentPath("/common/help");
```

`getRuntimeConfig()` синхронно возвращает readonly карту строк для текущей компиляции. `appUrl(path)` строит адрес относительно публичного адреса собственного приложения. `deploymentPath(path)` добавляет общий deployment-префикс страницы. Эти функции решают разные задачи: конкретные примеры находятся в [префиксах](../../deployment/prefixes/) и [runtime-настройках](../../deployment/runtime-config/).

Подпуть `@micro-chef/runtime/internal` экспортируется для интеграций сборщика и сервера; обычному приложению он не требуется. Не добавляйте `@micro-chef/runtime` в Module Federation shared: состояние должно оставаться привязанным к собственной компиляции, чтобы host и remote не смешивали runtime config и адреса.
