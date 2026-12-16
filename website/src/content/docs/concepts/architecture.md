---
title: Архитектура Micro Chef
description: Границы CLI, Core, сборщика, серверного провайдера и браузерного runtime.
sidebar:
  order: 1
---

Micro Chef объединяет конфигурацию приложения, команды, сборщик и HTTP-сервер через несколько самостоятельных контрактов. `chef.config.ts` описывает приложение; пресет выбирает Chef-плагины; плагины регистрируют команды и расширения. Сборка фронтенда принадлежит Rsbuild, а запуск сервера — выбранному серверному провайдеру. Это позволяет добавлять прикладные команды без загрузки сборщика и менять серверную реализацию без изменения Core.

## Карта пакетов

| Пакет                                       | Ответственность                                                                                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `@micro-chef/cli`                           | Исполняемая команда `chef`, публичный фасад конфигурации, пресеты, окружение, валидация, разбор аргументов, сигналы процесса, создание проектов |
| `@micro-chef/core`                          | Граф Chef-плагинов, реестр команд, hooks, extension points, сессия команды, освобождение ресурсов, общий логгер                                 |
| `@micro-chef/transformer-override-url`      | Подмена адресов бэкендов и remotes из окружения по `attributes.name`                                                                            |
| `@micro-chef/plugin-rsbuild`                | Команды build/dev/preview, отображение настроек Chef в Rsbuild, композиция технической конфигурации, проверки защищённых параметров             |
| `@micro-chef/server`                        | Нейтральный `ServerProvider`, HTTP-контракты, backend/resource proxy, заголовки, CSP, runtime-настройки и общие серверные утилиты               |
| `@micro-chef/plugin-elysia`                 | Реализация провайдера на Elysia, серверные модули, dev-мост и production-артефакт                                                               |
| `@micro-chef/plugin-module-federation`      | Управляемая интеграция Module Federation, этап `mf` команды `types`, remote entry, получение типов и регистрация remote-прокси                  |
| `@micro-chef/plugin-openapi`                | Генерация типов, Fetch-клиентов и дополнительных интеграций через Kubb                                                                          |
| `@micro-chef/plugin-env-types`              | Генерация типов переменных окружения из `.env.example`                                                                                          |
| `@micro-chef/plugin-tailwind`               | Подключение Tailwind CSS 3 при наличии конфигурации в приложении                                                                                |
| `@micro-chef/plugin-tanstack-router`        | Генерация маршрутов и разделение кода для приложений с TanStack Router                                                                          |
| `@micro-chef/plugin-kubernetes-entry-point` | Удаление корневого `index.html` после сборки в режиме `prod` для Kubernetes                                                                     |
| `@micro-chef/server-entry-point`            | Управление доступом к странице и типам remote при запуске standalone                                                                            |
| `@micro-chef/server-feature-proxy`          | Выбор источника микрофронтов на feature-стенде и выбор backend в Kubernetes                                                                     |
| `@micro-chef/runtime`                       | Браузерные `appUrl`, `deploymentPath` и синхронный `getRuntimeConfig`                                                                           |

Сборщик, браузер и сервер используют единые правила для имён контейнеров
и внутренних путей микрофронтов. Они находятся в `@micro-chef/runtime/internal`.
Приложения используют публичные функции из `@micro-chef/runtime`.

Core не импортирует CLI-парсер, Rsbuild, Module Federation или Elysia. Например, Core проверяет конфликт имён команд, но конкретные резервы `build`, `dev`, `preview`, `types` и `create` получает от CLI. Аналогично Core знает, как последовательно применить extension point, но ничего не знает о HTTP или форме Rsbuild-конфига.

Полная схема `ChefConfig` принадлежит CLI. Нейтральные серверные структуры определены в `@micro-chef/server`; типы интеграции Rsbuild — в его Chef-плагине; Elysia-типы серверных модулей — в Elysia-пакете. Прикладной код обычно импортирует удобный фасад CLI, а авторы инфраструктурных плагинов используют пакет, которому принадлежит нужный контракт.

## Три разных значения слова «плагин»

**Chef-плагин** содержит `id`, `apiVersion: 1` и синхронный `setup(api)`. Он работает на уровне CLI: регистрирует команду, hook или contributor. Список задаётся в `plugins` конфигурации или пресета.

**Rsbuild-плагин** работает внутри сборщика. Его добавляют в технический `config.plugins` через contributor `rsbuildConfigPoint` либо `rsbuild.configure`. У него свой API и свой lifecycle; он не получает `PluginAPI` Micro Chef.

**Federation runtime plugin** выполняется в браузерном runtime Module Federation. Micro Chef подключает собственную интеграцию адресации remote entry. Этот объект также не является Chef-плагином и не помещается в верхнеуровневый `plugins`.

Следовательно, объект со свойством `setup` ещё не определяет вид плагина. Важны владелец контракта, место регистрации и момент выполнения. Например, React, Sass и Typed CSS Modules встроены в Rsbuild backend и загружаются при подготовке сборщика; отдельные Chef-плагины для их включения не нужны.

## Стандартный и пользовательский пресет

Если `preset` отсутствует, CLI использует `createDefaultPreset()`. Он подключает `chef:rsbuild`, `chef:elysia` и `chef:federation`. OpenAPI в стандартный набор не входит. `federation: false` отключает federation-плагин после проверки объявленных плагинов; ошибки в metadata или повторяющихся `id` не скрываются этим флагом.

Явный `preset` заменяет неявный стандартный. Даже `preset: {}` означает пустой набор по умолчанию. Чтобы расширить стандартный набор, объявите `extends: createDefaultPreset()` в собственном пресете. Подробнее о композиции — в [пресетах](../../reference/presets/).

```ts
import {
  createDefaultPreset,
  defineConfig,
  definePreset,
} from "@micro-chef/cli";
import { diagnostics } from "./tools/diagnostics/plugin";

const projectPreset = definePreset({
  extends: createDefaultPreset(),
  plugins: [diagnostics()],
});

export default defineConfig({
  preset: projectPreset,
  app: { scope: "demo", name: "catalog" },
});
```

Пресет — композиция настроек и плагинов, а не работающий сервер. Его `server.modules` задаёт ссылки на серверные модули, которые впоследствии разрешит Elysia. Метаданные плагинов и callbacks сохраняют идентичность; они не превращаются в сериализованный production-конфиг.

## Поток управления

```text
chef.config.ts + preset + окружение
                |
        configTransformers
                |
         граф Chef-плагинов
                |
         синхронный setup
                |
   разбор command options + resolve
                |
           CommandContext
                |
     beforeCommand -> lazy handler
                |
       команда выбирает действие
        /          |           \
      build       dev        preview
        |          |           |
  Rsbuild config   |       provider.preview
  + contributors  |
  + configure ----+
        |          |
    клиентская   compiler bridge
      сборка       |
        |     provider.startDev
  provider.build
                |
    afterCommand / onCommandError
                |
        освобождение ресурсов
```

Точная последовательность, включая ветки help/create, описана в [жизненном цикле](../lifecycle/). Эта схема показывает границы ответственности: команда выбирает действие, Core обеспечивает выполнение и cleanup, а конкретные тяжёлые модули загружаются внутри handler или contributor.

## Где проходит серверная граница

Серверный провайдер отвечает за серверную часть build, dev и preview. Перед очисткой output сборщик запрашивает у провайдера список входных файлов, чтобы защитить их от удаления. После компиляции он передаёт провайдеру список публичных файлов текущей сборки. Rsbuild backend не импортирует Elysia и не знает формат `chef.server.ts`.

В dev сборщик предоставляет middleware и WebSocket-мост. Провайдер объединяет их с серверными маршрутами и backend-прокси на адресе приложения. В production провайдер сохраняет необходимые настройки и код серверных модулей в артефакте. При preview он читает этот артефакт, а не пересобирает клиент.

Публичный серверный модуль через `defineServer` — способ расширить Elysia-провайдер. Это более узкая задача, чем написать новый `ServerProvider`: для собственных API-маршрутов, middleware и общих модулей обычно достаточно [серверных модулей](../../server/modules/).

## Защищённые параметры и доверие

Конфигурация, пресеты и плагины выполняются как доверенный код процесса. Они могут читать окружение и выполнять I/O; CLI не представляет собой sandbox для стороннего TypeScript. При этом Micro Chef проверяет собственные инварианты: граф зависимостей, конфликты команд, единственность провайдера, допустимый output, управляемую федерацию, `root`, режим и строгий порт.

`rsbuild.configure` — техническая точка настройки, но она не отменяет эти инварианты. Защита повторяется после native hooks сборщика, потому что финальная конфигурация может отличаться от объекта, возвращённого пользователем. Настройки браузерного runtime и серверные секреты также имеют разные пути: только явно объявленные публичные значения должны попадать в клиент.

Справочник экспортов находится в [публичном API](../../reference/public-api/). Для нового Chef-плагина начните с [руководства автора](../../plugins/authoring/), для собственного технического pipeline — с [extension points](../../plugins/extensions/).
