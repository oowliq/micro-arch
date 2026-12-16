# Переработка инфраструктуры Micro Chef

Расширение 2026-12-15. Опциональный плагин Storybook использует общий
набор React и стилей Rsbuild. Для отдельного процесса Bun плагины могут
добавить ESM-модули через `componentModulesPoint` с экспортом
`configureComponents(config, root)`. Так работает Tailwind 3. Серверный
провайдер Elysia реализует необязательный `startDevUpstream` с HTTP/WS
на loopback после собственных маршрутов и прокси. Мост компилятора
`chef dev` выделен в `dev-bridge.ts`. Обе сборки используют общее разрешение
адресов Federation. [Подключение и ограничения](../website/src/content/docs/plugins/storybook.md).

Командой `chef types` владеет CLI. Через `typeGenerationPoint` из Core
плагины подключают генераторы к этапам `env`, `openapi`, `css` и `mf`.
CLI задаёт их порядок и проверяет `--exclude` до запуска первого этапа.
Команда доступна с любым пресетом. Этап CSS использует отдельную компиляцию
стилей без записи бандла. [Контракт](../website/src/content/docs/reference/cli.md#types).

Плагин `@micro-chef/plugin-env-types` подключается явно и генерирует
декларации по ключам `.env.example` через `beforeCommand` для build/dev.
В `src/env.d.ts` он подключает `@micro-chef/cli/client` с типами
изображений даже без `.env.example`. Плагин не импортирует CLI или сборщик.
[Подключение](../website/src/content/docs/guides/environment.md#типы-переменных-окружения).

Пакет `@micro-chef/plugin-kubernetes-entry-point` подключается явно и
обрабатывает `afterCommand` после успешного build. Плагин использует
`BuildConfig` из `@micro-chef/plugin-rsbuild` и не зависит от CLI.
[Условия удаления HTML](CONFIGURATION.md#точка-входа-для-kubernetes).

Расширение 2026-12-14: отдельный `@micro-chef/plugin-tanstack-router`
регистрирует contributor в `rsbuildConfigPoint`. В build/dev он подключает
Rspack-адаптер TanStack при прямой зависимости `@tanstack/react-router` в
package.json приложения. Setup синхронный; генератор загружается лениво.
Core, ChefConfig и стандартный пресет не меняются.
[Подключение](../website/src/content/docs/plugins/tanstack-router.md).

Расширение 2026-12-14: отдельный `@micro-chef/plugin-tailwind` с Tailwind CSS 3
и PostCSS регистрирует contributor в `rsbuildConfigPoint`. Он активен только
для build/dev при наличии `tailwind.config.*` в root приложения. Setup
синхронный; зависимости и конфиг загружаются лениво. Core, ChefConfig и
стандартный пресет не меняются.
[Подключение](../website/src/content/docs/guides/react-styles.md#tailwind-css-3).

Расширение 2026-12-10: `federation.runtimePlugins` задаёт пути или пары
`[путь, options]`, разрешаемые от root приложения и подключаемые после встроенных
runtime-плагинов. Пресеты заменяют список целиком; Core не меняется.
[Контракт](CONFIGURATION.md#runtime-плагины-federation).

Расширение 2026-12-09: dev читает запрошенные MF-манифесты и до ответа
регистрирует публичные прокси вложенных root-relative зависимостей.
Реестр с валидацией принадлежит server, обновление HTTP/WS-маршрутов — Elysia;
Rsbuild передаёт dev-provider имя локального приложения. Core и production
не меняются. [Контракт](superpowers/specs/2026-12-09-lazy-remote-discovery-design.md).

Совместимость 2026-12-09: MF-контейнеры постоянно используют прежнюю схему
`scope_name` вместо `chef_…`; `/` и все дефисы заменяются на `_`.
Нормализация едина для приложения, remotes и типов; коллизии известного
графа отклоняются. Runtime-патчей и флага нет.
[Контракт](superpowers/specs/2026-12-09-legacy-container-names-design.md).

Уточнение 2026-12-08: `ServerProvider.reservedOutputPaths` объявляет пути
серверного артефакта; Elysia резервирует `server`. Rsbuild проверяет конечные
пути assets перед записью, включая результаты нативных плагинов. Корень
output не может совпадать со служебным каталогом проекта. CLI выполняет
полное разрешение настроек один раз, после разбора overrides; структурная
валидация остаётся перед setup. Preview обращается прямо к provider.
Core не меняется. [Контракт](CONFIGURATION.md#итоговая-конфигурация-и-каталог-сборки).

Адреса 2026-12-08: `dev.host/port` задают адрес разработки независимо от
`server.host/port`, сохраняемых в production-сборке. Обе секции имеют
defaults `localhost:3000`; выбор зависит от команды, а не mode. Общие
серверные options, headers, modules и publicUrl сохраняются.
[Контракт](superpowers/specs/2026-12-08-dev-address-design.md).

Расширение 2026-12-07: встроенная `chef create` выполняется до загрузки
проектного окружения/конфига/плагинов. Генератор лениво загружает GitLab-архив,
обрабатывает HBS и запускает pnpm install. Имя create зарезервировано CLI;
контракт Core не расширен. [Контракт](CREATE.md),
[дизайн](superpowers/specs/2026-12-07-create-project-design.md).

Серверный контракт 2026-12-04: `chef.server.ts` экспортирует
`defineServer({ setup?, routes? })`. Setup получает фактический корневой Elysia
до встроенных обработчиков; routes — приложение под basePath. Общие и backend
заголовки поддерживают null-удаление и наследование по каждому полю.
Предыдущие `chef.server.config.ts`/`configure` отклоняются с миграционной
диагностикой. [Дизайн](superpowers/specs/2026-12-04-server-module-design.md).

Дополнительный пакет `@micro-chef/plugin-openapi` реализует `chef openapi` и
beforeCommand для dev/build через программный API Kubb. Он не расширяет Core,
ChefConfig или Rsbuild: schema/outputDir передаются фабрике, backends читаются
из итогового контекста команды. Генераторы выбираются по прямым зависимостям
приложения. Публичный entrypoint не загружает Kubb. Подробности — [OPENAPI.md](OPENAPI.md).

Актуальное расширение 2026-12-02: один конфигурационный `preset` с наследованием `extends` и ранняя
цепочка `configTransformers` перед setup. Она заменяет `chefConfigPoint` и
пресеты-массивы плагинов, исторически описанные ниже. Core не меняется;
CLI владеет композицией и схемами. Стандартный MF читает итоговые настройки,
backend URL и host/port сохраняются в production-артефакте при build.
Контракт — [CONFIGURATION.md](CONFIGURATION.md).

Серверные обработчики перенесены в необязательный chef.server.ts,
общий для dev и production. Основной конфиг поставляет JSON server.options;
серверная сборка больше не использует AST-проекцию и ts-morph. Публичный helper
имеет отдельный entrypoint @micro-chef/cli/server. Подробности — [SERVER.md](SERVER.md).

Дата: 2026-12-01. Основание: пользователь попросил читаемый код, зрелые библиотеки, Turborepo и понятные имена пакетов. Размер зависимостей CLI не является ограничением.

## Целевая структура

- `@micro-chef/core` — контракты плагинов, граф, регистрация и lifecycle. Отдельные модули для каждой ответственности.
- `@micro-chef/cli` — executable `chef`, публичный defineConfig, Zod-схемы, Commander-приложение и стандартный пресет. Прежний промежуточный пакет micro-chef объединяется с CLI.
- `@micro-chef/plugin-rsbuild` — три сборочные команды, композиция Rsbuild, инварианты и безопасный output.
- `@micro-chef/plugin-module-federation` — MF2 contributor и его проверки.

Bun 1.4.5 предоставляет `bun fmt`, но установленный бинарник не предоставляет `bun lint`. Форматирование — Bun, lint — Biome без включённого форматтера. Prettier удаляется. tsdown 0.23.7 собирает ESM и .d.ts всех пакетов; TypeScript проверяет типы отдельной задачей. Turborepo управляет графом сборки, unit/typecheck и dev; интеграционные процессы и browser smoke не кешируются.

## Правила реализации

Полные осмысленные имена, блоки у условий/циклов, функции с одной задачей, явные типы на границах. Пустые строки разделяют декларации и логические этапы внутри функций; связанные операции остаются вместе. Относительные импорты исходников не содержат расширения .js. Комментарии объясняют причины и инварианты. Не заменять читаемость количеством абстракций. Ошибки Zod показывают поля и причины без дампа значений. Commander отвечает за токенизацию, options и help; Chef отвечает за обнаружение проектных команд и lifecycle.

## Этапы

- [x] Переименовать пакеты, объединить facade/CLI, подключить Turborepo, Bun fmt и Biome.
- [x] Заменить ручную валидацию Zod-схемами и вынести resolve/типы/ошибки по модулям.
- [x] Перевести bootstrap, parsing и help на Commander, сохранить lazy help и plugin commands.
- [x] Разделить core registry/lifecycle и Rsbuild pipeline на небольшие читаемые модули.
- [x] Обновить примеры, CI, packaging smoke и контекст. Проверить холодный/кешированный build, lint, types, unit/integration, Chromium, tarballs; провести отдельное итоговое ревью.

## Не меняем

Поведение build/dev/preview, формат chef.config.ts, явно заданный shared, строгие порты, ограничение output по реальным путям, защиту federation, cleanup и секретных env. Переименование import paths — намеренное изменение до публикации; в README будет таблица миграции.

## Карта исходников

- `packages/core/src/plugin-types.ts` — публичный контракт плагинов.
- `plugin-graph.ts` — проверка metadata и стабильный порядок зависимостей.
- `command-registry.ts` — проверка имён, aliases/options и атомарная регистрация.
- `registry.ts` — связывание команд, extension points и hooks; закрытие регистрации.
- `resources.ts` и `session.ts` — освобождение ресурсов и выполнение команд.
- `packages/cli/src/application/` — двухфазный bootstrap/command parsing, справка, запуск и сигналы.
- `packages/cli/src/configuration/` — публичные типы, Zod schema, диагностика и resolution.
- `packages/plugin-rsbuild/src/mapped-config.ts` — отображение ChefConfig в Rsbuild.
- `compose-config.ts` — contributors, configure и защита управляемых настроек.
- `backend.ts` — native validation и lifecycle сборщика/серверов.
- `commands/dev.ts` — запуск dev backend и ожидание abort/ошибки; прежний одноразовый диспетчер `serve.ts` удалён.
- `packages/plugin-module-federation/src/plugin.ts` — ленивое подключение MF2.
- `packages/plugin-elysia/src/server-module.ts` — поиск и загрузка chef.server.ts; `build.ts` собирает модуль вместе со снимком данных без AST-проекции.

## Итоги проверки

Полный `pnpm check` прошёл: 40 unit/integration и 2 Chromium tests, typecheck/lint/format, сборка четырёх пакетов и независимый consumer из tarballs. Отдельно проверены холодная сборка без dist и кеш Turbo.

Ревью выявило две регрессии, обе исправлены: Commander больше не смешивает literal `no-*` с отрицанием другого флага; Turbo передаёт `PUBLIC_*` в app dev/build. Вторая настройка ограничена публичными переменными; остальные нужные shell-переменные добавляются явно. Интеграции и app tasks не кешируются.

Последующее изменение: единый русскоязычный логгер и pin Rsbuild 2.3.6/MF 2.9.4 описаны в [LOGGING.md](LOGGING.md). Актуальные результаты проверок — в STATUS.md.

## Scoped federation

Последующее согласованное изменение заменяет прежний контракт конфигурации: обязательные `app.scope` и `app.name`, remotes-массив строк или объектов с обязательным `name` и необязательным `entry`. URL по имени — `/scope-name/mf-manifest.json`. Собственный путь теперь задаётся `basePath` (по умолчанию `""`, корень); он не выводится из scope/name. `assetPrefix: auto` сохраняет origin remote, а HTML использует отдельный абсолютный путь assets от basePath. Это намеренный breaking change до публикации; прежний объект `alias: "name@url"` больше не принимается. Примеры и fixtures мигрированы. См. [дизайн](superpowers/specs/2026-12-01-scoped-federation-design.md).

## Elysia

Добавлен пятый пакет `@micro-chef/plugin-elysia`: серверный контракт, Elysia lifecycle, dev-мост, выделение server-конфига и production bundle. Контракт chef.server.ts принадлежит серверному пакету, полная Zod-схема ChefConfig — CLI. Rsbuild остаётся владельцем build/dev/preview команд и использует нейтральный ServerProvider из @micro-chef/server. createElysiaPlugin() регистрирует его через setup; стандартный пресет включает Elysia, а явный preset заменяет неявный стандартный пресет. Preview делегируется провайдеру без создания сборщика. Подробности и ограничения — [SERVER.md](SERVER.md), принятый дизайн — [Elysia](superpowers/specs/2026-12-01-elysia-design.md).

## Встроенный React

По уточнению пользователя @rsbuild/plugin-react поставляется внутри @micro-chef/plugin-rsbuild и автоматически включается в базовую конфигурацию backend. Импорт ленивый, только при выполнении сборочной команды. Проекты не устанавливают и не регистрируют его вручную; react/react-dom остаются runtime-зависимостями приложения, shared задаётся явно.

Дополнение 2026-12-08: таким же образом встроены `@rsbuild/plugin-sass`
и `@rsbuild/plugin-typed-css-modules`. Dev/build компилируют Sass/SCSS и
генерируют `.d.ts` рядом с импортированными CSS Modules, включая Sass/SCSS.
Плагины используют стандартные настройки; Sass-компилятор поставляется с
Sass-плагином. Новых полей ChefConfig нет.

## Серверный контракт

Дополнение 2026-12-07: `server.modules` конкатенируется при композиции пресетов.
Elysia разрешает ссылки, выполняет все setup перед изолированными routes и
включает модули в серверный артефакт. Локальный `chef.server.ts` идёт последним.
[Контракт](superpowers/specs/2026-12-07-preset-server-modules-design.md).

Выделен шестой пакет `@micro-chef/server`: ServerProvider, ServerHandle, DevelopmentBridge, общие настройки и BackendProxy/normalizeBackends. Core не менялся в рамках этого выделения. Rsbuild больше не зависит от Elysia ни в runtime, ни в типах или package.json. Общий контракт передаёт root и JSON-данные options; Elysia самостоятельно загружает серверный модуль. Production-протокол и путь артефакта перенесены в Elysia preview handler.

CLI владеет preset/extends в схеме: части конфигурации объединяют настройки и plugins; экземпляры плагинов не попадают в замороженный resolved config. serverPlugin удалён. Provider разрешается перед build/dev/preview, отсутствие и несколько регистраций — ошибки. Подробный контракт — [SERVER.md](SERVER.md#серверный-chef-плагин), актуальный дизайн — [серверный плагин](superpowers/specs/2026-12-01-server-plugin-design.md).

## Пользовательские пресеты

`ChefPreset` — объект настроек с plugins/configTransformers; `definePreset` и `createDefaultPreset()` — публичные helpers. `preset: {}` не подменяется стандартным. Пресет наследует одного родителя через `extends`; плагины и трансформеры добавляются от родителя к потомку. Циклы отклоняются до setup. Композиция и трансформеры выполняются до графа/setup. Ошибочные регистрации не исчезают при отключении MF; граф активных плагинов также проверяется перед setup.

Rsbuild-фабрика больше не принимает Registry и mutable overrides: `createRsbuildPlugin()` использует ограниченный `ExtensionExecutor` из Core через `api.extensions.apply` после setup. Options передаются handler при запуске. Core не знает о HTTP/пресетах/backend. Полная спецификация — [single-preset-design](superpowers/specs/2026-12-02-single-preset-design.md).

## Сборка пакетов через tsdown

По запросу пользователя пакеты репозитория собираются tsdown 0.23.7 с общей конфигурацией `tsdown.config.ts`. Turborepo сохраняет граф зависимостей и учитывает общий конфиг в cache key. У CLI две точки входа (публичный API и bin), у Elysia — публичные index/dev/build/production. Зависимости пакетов не встраиваются; ленивые handlers остаются отдельными чанками. Старые `tsconfig.build.json` удалены, `tsc --noEmit` остаётся независимой проверкой.

Исходники используют импорты без .js. В `dist`, package exports и файловых URL готовых артефактов расширения сохраняются для ESM. Сборка приложений (`chef build`) по-прежнему принадлежит Rsbuild, standalone-сервер — Bun.build: это поведение CLI, а не сборка пакетов репозитория.

## Backend-схема и таблица файлов

Ручная проверка `backends` заменена общей `backendsSchema` на Zod 4.6.7 в `@micro-chef/server`. CLI использует её напрямую внутри полной `ChefConfig`; `normalizeBackends` сохраняет runtime-проверку standalone и безопасные русские сообщения. Строгие поля, ограничения и нормализация from, проверка дубликатов остаются общими. По уточнению 2026-12-02 to проверяется только на строку и сохраняется без разбора URL и нормализации. Ошибки CLI содержат отдельные пути `backends.<index>.<field>`.

Сводка файлов Rsbuild использует cli-table3 0.6.5: без рамок и собственных цветов, с выравниванием размеров и обрезкой имён длиннее 80 экранных колонок. Вывод остаётся через Logger с сохранением logLevel, русских подписей и итогового размера. Ширина имён вычисляется `Bun.stringWidth`, перенос строк не включён.

## Dev-прокси микрофронтов

`federation.devOrigin` дополняет относительные entry; абсолютные entry имеют
приоритет. MF-плагин в dev строит отдельные browser URL и подключает потоковый
HTTP middleware через Rsbuild server.setup. `chef build --proxy-remotes`
сохраняет такие же маршруты в ServerBuildSettings.resourceProxies; preview
и standalone читают их из артефакта. Общий потоковый обработчик и фильтрация
hop-by-hop headers находятся в @micro-chef/server. Core не знает о federation;
обёртка ошибок contributor сохраняет сообщения и exitCode известных ChefError.
Types используют typesOrigin, затем devOrigin только в dev. Без флага production
entries сохраняются. Remote с exposes собирает динамические чанки заранее: lazy compilation
по origin страницы иначе обращается к host. Подробности и границы —
[контракт dev-прокси](superpowers/specs/2026-12-02-federation-dev-proxy-design.md).

## Уточнения архитектурного аудита

Уточнения 2026-12-14. В пакете Rsbuild модуль `backend.ts` управляет
жизненным циклом сборки и сервера. Проверки нативного компилятора находятся
в `compiler.ts`, настройка канала обновлений в `hmr.ts`, подготовка
параметров и перечня файлов провайдера в `server-input.ts`. Собственные
входы провайдер объявляет до очистки output. После сборки получает
перечень файлов только текущей компиляции и копируемых public-каталогов.

Форматы внутренних путей и имена контейнеров определены один раз в
`runtime/src/federation.ts`. Браузер и dev-сервер используют одни правила
для вложенного manifest. В `server-feature-proxy` разбор маршрута отделён
от выбора upstream и пересылки ответа. Оба режима, legacy и gateway,
сохраняют прежние правила привязки ресурсов к источнику.

Доступ к `app.wrap`, массивам событий и уже зарегистрированным маршрутам
Elysia сосредоточен в `plugin-elysia/src/elysia-adapter.ts`. При обновлении
зависимостей проверяйте ранние ответы, ошибки, заголовки и WebSocket.
За чтение финального `shared` нативного плагина отвечает
`plugin-module-federation/src/native-federation.ts`. Если форма плагина
не позволяет проверить настройки, Chef сообщает о несовместимости до
компиляции.

Корневой каталог сборки принадлежит Chef: output.dir и явный --out-dir — единый
контракт build/preview. Rsbuild configure и native hooks не могут направить
запись или очистку в другой каталог; внутренние пути assets остаются свободными.

CLI использует одно описание общих параметров для разбора аргументов,
справки и резервирования имён. В Core передаются эти имена и таблица
владельцев команд. Для самостоятельных вызовов `createRegistry()` сохранён
базовый набор `globalFlags`. Идентификаторы `rsbuildPluginId` и
`federationPluginId` экспортируют пакеты соответствующих плагинов.
Политика overrides остаётся в CLI, атомарная проверка имён и aliases в Core.

Elysia владеет отображением diagnostics Bun.build и сохраняет явный Cache-Control.
Dev-мост и backend-прокси используют одну фильтрацию hop-by-hop headers и не
распаковывают ответы. MF-проверка использует публичный PLUGIN_NAME библиотеки
вместо строкового литерала. Отключение lazy compilation для exposes и отдельный
HMR-мост остаются адаптацией к закреплённому стеку, не новым контрактом Core;
их замена требует проверки совместимости и сквозного HMR.

## Runtime-префикс окружения

Браузерный `@micro-chef/runtime` предоставляет `deploymentPath` и не зависит
от Core/CLI/сервера. Meta bootstrap общий для всей страницы, включая отдельные
копии runtime в remotes без HTML. Elysia читает CHEF_DEPLOYMENT_PREFIX при
запуске и готовит HTML; Rsbuild оставляет в build пустой контекст. MF runtime
plugin дополняет root-relative entry до регистрации. Core не меняется.
Внутренние серверные пути сохраняются: deployment-префикс снимает внешний
роутер. OpenAPI-плагин не изменён. [Контракт](DEPLOYMENT.md).

Совместимость 2026-12-08 с исправлением 2026-12-09: HTML-bootstrap выставляет
legacy `window.__MAIN_MFE_BASE_PATH` в общий префикс стенда (D, либо `/`).
A и B не добавляются: старые remotes дописывают собственный mount.
Remotes сохраняют значение страницы; `deploymentPath` продолжает читать meta.
Скрипт внешний и синхронный, CSP не ослабляется. [Контракт](DEPLOYMENT.md#совместимость-со-старым-micro-arch).

## Публичный runtime-конфиг

CLI владеет полем runtimeConfig; общая Zod-схема карты и серверные настройки
находятся в @micro-chef/server. Rsbuild добавляет собственный
runtime-модуль и список JS assets; Elysia читает env при старте и готовит JS
в памяти. @micro-chef/runtime предоставляет синхронный getRuntimeConfig,
изолированный внутри каждой компиляции; HTML и отдельный запрос не нужны.
Core и существующая семантика PUBLIC_* не меняются. [Контракт](RUNTIME-CONFIG.md).

## Единая адресация приложения

Исправление 2026-12-14: новый remote в старом локальном host использует
`__MAIN_MFE_BASE_PATH` как префикс dev-прокси для собственного API. Условия:
loopback-страница, отсутствие Chef meta/bootstrap, автоматический publicPath,
другой origin и отсутствие явного `server.publicUrl`. Ресурсы и остальные
варианты адресации не меняются. [Контракт](DEPLOYMENT.md#новый-remote-в-старом-локальном-host).

Согласованное уточнение 2026-12-03: `basePath` монтирует пользовательский Elysia
сервер и proxy remotes вместе с assets. `CHEF_APP_PREFIX` —
отдельный внешний префикс приложения, `CHEF_DEPLOYMENT_PREFIX` — общий префикс
стенда; ingress снимает оба. `appUrl` использует собственный publicPath компиляции или явный `server.publicUrl`
при CDN. `getRuntimeConfig` читает настройки прямо из runtime компиляции.
`@micro-chef/runtime` запрещён в shared. Отдельный opt-in `serverProxy` не меняет
политику readonly proxy ресурсов. В standalone credentials требуют явного разрешения. В локальных dev и preview серверные маршруты передают их по умолчанию.
Core не меняется. Старый dev middleware удалён: dev/production используют
общий provider и транспорт. Сегмент `__chef` зарезервирован для proxy.
Это намеренная миграция до публикации; [контракт и переход](DEPLOYMENT.md).

## Полный dev-прокси подключённых приложений

Последующее уточнение пользователя: `chef dev` автоматически проксирует сервер
каждого объявленного remote, включая обычный публичный путь из каталога manifest.
Credentials API передаются по явно согласованному dev-контракту; per-remote
`credentials: false` отключает их. Использован существующий HTTP/WS transport;
backends remote исполняет удалённый сервер. Явные локальные handlers/backends
выше автоматических публичных путей, конфликтующие mounts отклоняются.
Build сохраняет прежний opt-in. [Дизайн](superpowers/specs/2026-12-03-full-dev-remote-proxy-design.md).

## Shared в development — 2026-12-09

В `chef dev` с эффективным development-режимом MF использует `loaded-first`:
локальные shared-зависимости загружаются до потребления production remotes.
Это сохраняет development React DOM и React Refresh локального приложения.
Dev-only runtime hook загружает поставщиков по запросу для shared без локального
provider (`import: false`). Состав shared, singleton и требования версий не меняются;
build и production mode сохраняют `version-first`. Core не меняется.
[Контракт и ограничения](../website/src/content/docs/guides/development.md#react-refresh-и-production-remotes).

## Runtime-логи

Consola и Logger сохраняются общими для CLI и backend. Core форматирует
текст/JSON по NODE_ENV и сериализует только стандартные свойства Error;
HTTP-поля и уровни сервера принадлежат @micro-chef/server, подключение
наблюдателей — Elysia. User middleware сохраняет прежнюю область действия.
Bun.build оставляет NODE_ENV для запуска контейнера. Framework validation
errors очищаются от входных значений; streaming не буферизуется ради логов.
[Контракт](LOGGING.md#формат-окружения-и-http).

## Серверный feature-прокси — 2026-12-10

Отдельный opt-in пакет `@micro-chef/server-feature-proxy` подключается через
server.modules. При CHEF_DEPLOYMENT_PREFIX выбирает feature по manifest, только
при 404 — обычный стенд. Выбор общий для ресурсов/API/WS одного mount и
фиксируется на срок процесса; вложенные MFE выбираются независимо. Общий
HTTP/WS транспорт Elysia доступен через subpath `proxy`; политика принадлежит
новому пакету. Core и стандартный пресет не меняются.
Экспорт `/runtime` подключается через federation.runtimePlugins точки входа.
Он регистрируется глобально для будущих дочерних runtime, переписывает remote
entries и snapshot dependencies на служебный gateway внутри mount точки входа.
Gateway выбирает feature/default через HTTP, поэтому catch-all ingress для
отсутствующих дочерних МФЕ не нужен. Логический mount передаётся base64url без
encoded slash; старый серверный режим сохранён. Authorization/Cookie передаются
same-origin upstream, HTTP Set-Cookie сохраняются с сопоставлением scoped Path.
Общий реестр хранит только источник; manifest запрашивается заново для каждого
пользователя. [Контракт авторизации](superpowers/specs/2026-12-10-feature-proxy-auth-design.md).
[Контракт и ограничения](FEATURE-PROXY.md).

### Повторный выбор feature — 2026-12-11

Gateway manifest повторяет feature-first при каждой новой загрузке. Для auto
publicPath ресурсы привязаны к source-bound URL, а не к общему выбору процесса.
Старые страницы сохраняют свой upstream, новые видят появившийся feature без
restart. Legacy server-only не меняется. [Контракт](superpowers/specs/2026-12-11-feature-proxy-reselection-design.md).
