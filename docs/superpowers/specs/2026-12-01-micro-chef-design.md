# Micro Chef: архитектура MVP

> Расширение 2026-12-16. Серверный модуль может исключить файлы из списка
> публичной статики при запуске через `excludeAssets(command)`. Пакет
> `@micro-chef/server-entry-point` использует этот механизм в standalone.
> [Контракт](../../SERVER.md#доступ-к-точке-входа-и-типам).

> Уточнение 2026-12-16. После `build --proxy-remotes` preview проксирует
> весь публичный путь объявленного remote по HTTP и WebSocket. В preview,
> как и в dev, серверные маршруты передают credentials по умолчанию.
> Служебные ресурсы и standalone сохраняют прежний контракт.
> [Подробнее](../../SERVER.md#прокси-ресурсов-микрофронтов-в-сборке).

> Расширение 2026-12-15. `--debug` показывает ход выполнения проектной команды.
> CLI сравнивает настройки после трансформеров, Core измеряет вызовы и указывает
> владельцев хуков и расширений, плагины сообщают причины пропуска.
> При ошибке этап виден и без трассировки. [Контракт](../../LOGGING.md#трассировка-команды).

> Расширение 2026-12-15. Встроенный плагин Rsbuild выпускает публичный
> `__chef/meta.json` при build и dev независимо от Federation. Preview и
> standalone раздают готовый файл под `basePath` через обычную статику.
> [Поля и источники](../../../website/src/content/docs/guides/build-preview.md#метаданные-микрофронтенда).

> Расширение 2026-12-15. Плагин `@micro-chef/plugin-storybook` добавляет
> команды `storybook` (по умолчанию development) и `storybook-build`.
> CLI запускает Storybook с Rsbuild в отдельном процессе Bun. Обе команды
> добавляют пресет Chef после настроек проекта без изменений в `.storybook/main.ts`.
> Elysia принимает запросы на одном локальном origin и проксирует HTTP/WS
> к Storybook после маршрутов Chef.
> Потребление Federation включается отдельно. Core и стандартный пресет
> не меняются. [Контракт](../../../website/src/content/docs/plugins/storybook.md).

> Расширение 2026-12-15. CLI регистрирует общую команду `chef types`.
> Подключённые плагины выполняют этапы `env`, `openapi`, `css`, `mf`
> через точки расширения Core. Список `--exclude` отключает выбранные этапы.
> Отключение Federation убирает только этап MF. Команда не запускает проверку
> TypeScript или сборку приложения. Для CSS используется отдельная компиляция стилей.
> [Контракт команды](../../../website/src/content/docs/reference/cli.md#types).

> Расширение 2026-12-15. Отдельный Chef-плагин `@micro-chef/plugin-env-types`
> создаёт `src/variables.d.ts` из ключей `.env.example` перед build/dev и
> подключает файл из `src/env.d.ts`, сохраняя ручные объявления.
> Декларации импортов изображений доступны отдельно через
> `@micro-chef/cli/client`. Плагин добавляет эту ссылку даже без `.env.example`,
> если в `src/env.d.ts` ещё нет типов изображений.
> [Контракт](../../../website/src/content/docs/guides/environment.md#типы-переменных-окружения).

> Расширение 2026-12-14. Корневой `attributes` доступен трансформерам и
> плагинам отдельно от атрибутов приложения, remotes и бэкендов. Отдельный
> пакет `@micro-chef/plugin-kubernetes-entry-point` учитывает этот словарь
> при удалении стартовой страницы после сборки. Стандартный пресет не меняется.
> [Условия и подключение](../../CONFIGURATION.md#точка-входа-для-kubernetes).

> Уточнение 2026-12-14 по итогам аудита. До очистки output сборщик
> проверяет конфиг и входные файлы, объявленные серверным провайдером.
> После компиляции передаёт провайдеру список публичных файлов этой сборки.
> Прокси и resolver адресов backend регистрируются в корневом `setup`.
> Потеря регистрации при замене корня и регистрация в изолированных
> `routes` прерывают запуск. Chef освобождает ресурсы прокси в обратном
> порядке при ошибке инициализации и при остановке.
> [Контракт](../../SERVER.md#серверный-chef-плагин).

> Расширение 2026-12-14: opt-in `@micro-chef/plugin-tanstack-router`
> подключает официальный Rspack plugin в build/dev при наличии
> `@tanstack/react-router` в зависимостях приложения. Генерация дерева и
> code splitting настраиваются фабрикой и tsr.config.json; пути принадлежат
> root приложения. Core и стандартный пресет не меняются.
> [Контракт](../../../website/src/content/docs/plugins/tanstack-router.md).

> Исправление 2026-12-14: `appUrl` нового remote учитывает dev-прокси старого
> локального host с `__MAIN_MFE_BASE_PATH`, без Chef meta/bootstrap. API другого
> origin идёт на loopback origin страницы под legacy-префиксом и mount remote.
> Явный `server.publicUrl`, ресурсы, Chef host и нелокальные страницы сохраняются.
> [Контракт](../../DEPLOYMENT.md#новый-remote-в-старом-локальном-host).

> Расширение 2026-12-14: opt-in Chef-плагин `@micro-chef/plugin-tailwind`
> содержит Tailwind CSS 3 и PostCSS, подключает обработку в build/dev при
> наличии `tailwind.config.*` в корне приложения через `rsbuildConfigPoint`.
> Core и стандартный пресет не меняются.
> [Контракт](../../../website/src/content/docs/guides/react-styles.md#tailwind-css-3).

> Расширение 2026-12-10: `federation.runtimePlugins` подключает пользовательские
> runtime-плагины MF после встроенных. Поддержаны пути и `[путь, options]`;
> ссылки разрешаются от root приложения, список в пресетах заменяется целиком.
> [Контракт](../../CONFIGURATION.md#runtime-плагины-federation).

> Расширение 2026-12-09: dev регистрирует вложенные root-relative remotes
> по мере загрузки MF-манифестов, до ответа браузеру. Core и production
> не меняются. [Контракт](2026-12-09-lazy-remote-discovery-design.md).

> Исправление 2026-12-09: контейнеры MF сохраняют прежнюю схему `scope_name`
> вместо hex, с проверкой коллизий приложения и remotes. Это поддерживает
> взаимные импорты старых и новых сборок без пересборки старых приложений.
> [Контракт](2026-12-09-legacy-container-names-design.md).

> Исправление 2026-12-09: legacy `window.__MAIN_MFE_BASE_PATH` содержит только
> `CHEF_DEPLOYMENT_PREFIX` (D, либо `/`), без A и B. Старые remotes добавляют
> собственный mount. [Контракт](2026-12-08-main-mfe-base-path-design.md).

> Исправление 2026-12-09: development dev использует MF `loaded-first`, чтобы
> production remote не подменял локальные shared-зависимости и React DOM.
> Для shared без локального provider поставщики загружаются по запросу.
> Build и production mode сохраняют `version-first`.
> [Контракт](../../../website/src/content/docs/guides/development.md#react-refresh-и-production-remotes).

> Уточнение 2026-12-08: provider объявляет `reservedOutputPaths`, сборщик
> проверяет конечные пути assets до записи. CLI разрешает итоговый конфиг
> один раз после command options; проверка формы остаётся перед setup.
> [Актуальный контракт](../../CONFIGURATION.md#итоговая-конфигурация-и-каталог-сборки).

> Изменение 2026-12-08: адрес разработки задаётся отдельным `dev.host/port`,
> production — `server.host/port`. Defaults независимы: `localhost:3000`.
> Выбор зависит от команды, а не mode.
> [Контракт и миграция](2026-12-08-dev-address-design.md).

> Расширение 2026-12-07: `server.modules` подключает серверные модули
> родительских/дочерних пресетов и приложения перед локальным `chef.server.ts`.
> [Контракт композиции и сборки](2026-12-07-preset-server-modules-design.md).

> Расширение 2026-12-07: генератор проектов теперь входит в CLI как встроенная
> команда `chef create` без конфигурации. Это заменяет исключение генератора
> из исходного MVP ниже. [Контракт](2026-12-07-create-project-design.md).

> Серверный контракт 2026-12-04: `chef.server.ts` и `defineServer({ setup, routes })`
> заменяют `chef.server.config.ts`/`configure`. Root setup распространяется на
> встроенные обработчики; routes монтируются под basePath. Общие/backend headers
> поддерживают наследование и удаление через null.
> [Приоритетный контракт](2026-12-04-server-module-design.md).

> Расширение 2026-12-04: перехват console.log/info/warn/error/debug во время
> работы CLI и сервера; [контракт](2026-12-04-console-capture-design.md).

> Расширение 2026-12-03: встроенные health endpoints и ограниченный graceful shutdown.
> См. [контракт проверок состояния](2026-12-03-health-checks-design.md).

> Расширение 2026-12-03: production HTTP-кеши, предварительное сжатие,
> валидаторы/Range и API-прокси без буферизации и общего дедлайна потока.
> См. [контракт HTTP](2026-12-03-production-http-design.md).

> Уточнение 2026-12-03: полный HTTP/WS proxy объявленных remotes в dev,
> публичные пути приложений и передача credentials API по умолчанию.
> Build сохраняет opt-in. [Приоритетный контракт](2026-12-03-full-dev-remote-proxy-design.md).

> Уточнение 2026-12-03: единая адресация `appUrl`, внутренний mount basePath
> для Elysia/static/runtime config/proxy и отдельный внешний CHEF_APP_PREFIX.
> Приоритетный [контракт и миграция](2026-12-03-application-addressing-design.md)
> заменяет прежнюю независимость пользовательских маршрутов и proxy от basePath.
>
> Уточнение 2026-12-03: публичный runtimeConfig встраивается в JS при запуске,
> включая remotes без HTML. Синхронный getRuntimeConfig заменяет JSON-контракт.
> См. [приоритетный контракт](2026-12-03-embedded-runtime-config-design.md).

> Расширение 2026-12-03: runtime-префикс стенда без пересборки, общий
> deploymentPath для remotes без HTML и автоматическое разрешение entries.
> См. [контракт](2026-12-03-deployment-prefix-design.md).

> Расширение 2026-12-02: `backends` поддерживает HTTP и WebSocket в dev,
> preview и standalone. См. [контракт backend-прокси](2026-12-01-backends-design.md).

> Расширение 2026-12-02: строковые `attributes` у приложения, federation remotes
> и backend-прокси доступны трансформерам и плагинам. См.
> [контракт атрибутов](2026-12-02-attributes-design.md).

> Расширение 2026-12-02: `--target standalone|kubernetes` выбирает назначение
> независимо от mode; трансформеры вычисляют backend-адреса при build.
> См. [контракт target](2026-12-02-build-target-design.md).

> Расширение 2026-12-02: автоматический dev-прокси объявленных remotes через
> federation.devOrigin с приоритетом абсолютного entry. Это заменяет требование
> CORS remote для стандартных Chef dev-сборок. См. [контракт](2026-12-02-federation-dev-proxy-design.md).

> Серверный контракт 2026-12-02: пользовательский код в chef.server.config.ts,
> данные server.options в основном конфиге; AST-проекция удаляется.
> См. [серверный модуль](2026-12-02-server-config-module-design.md).

> Расширение 2026-12-02: один `preset` с цепочкой `extends` и ранние
> `configTransformers` перед setup; затем разбор команд и CLI overrides.
> Backend URL и host/port фиксируются при сборке. Актуальный контракт —
> [наследование пресетов](2026-12-02-single-preset-design.md).

> По запросу пользователя проект переименован в «Микро Шеф» / Micro Chef: команда `chef`, файлы `chef.config.ts`/`chef.env.ts`, пакеты `@micro-chef/*`, API с префиксом `Chef`, идентификаторы `chef:*` и env `CHEF_*`. Старые имена не поддерживаются. Терминология документа обновлена, архитектурные границы сохранены.

> Последующее согласованное изменение: Elysia для dev/production через общий конфиг, см. [дизайн Elysia](2026-12-01-elysia-design.md) и ../../SERVER.md. Описания исходного dev/preview ниже исторические.
> Исторический документ исходного MVP. Актуальная структура из четырёх пакетов, Zod/Commander и инструменты описаны в docs/REFACTOR.md и README.md.
> Статус: утверждён пользователем 2026-12-01, MVP реализован. Актуальные проверки — в ../../STATUS.md.

## Назначение и решения

Micro Chef — CLI и набор инструментов для микрофронтендов на Rsbuild и Module Federation 2. Проект управляется через chef.config.ts. Повторяемые технические настройки собираются внутри Chef. MVP предоставляет chef build, chef dev и chef preview, а также публичную возможность плагина добавить команду.

Согласовано: компактное ядро, плагины, стандартный пресет; Rsbuild; MF2; использование Bun и pnpm. Пользователь утвердил приведённые ниже решения в составе дизайна MVP.

Принято: pnpm отвечает за workspace, зависимости и единственный lockfile; Bun — за запуск CLI и тестов. Поддержка Node.js как runtime CLI не входит в MVP. Совместимость выбранных версий Bun, Rsbuild и MF2 необходимо доказать интеграционным тестом до фиксации версий. При несовместимости изменение runtime требует отдельного решения, а не скрытой замены. MF2 обозначает поколение технологии, а не требование npm major=2.

## Рассмотренные подходы

1. Обёртка над Rsbuild: минимальный старт, но вспомогательные команды и жизненный цикл оказываются привязаны к сборщику.
2. Компактное ядро и плагины: небольшой публичный контракт, общие правила для встроенных и сторонних команд. Выбран пользователем.
3. Универсальная платформа со сменными сборщиками: лишняя сложность для единственного backend; не входит в MVP.

## Границы MVP

Входит: TypeScript-конфигурация; локальные/npm Chef-плагины, явно импортируемые проектом; build/dev/preview; MF2 producer, consumer и их сочетание; корректное завершение серверов; конфликты команд и зависимостей; пример внешнего плагина; интеграционный пример host + remote.

Не входит: SSR, деплой, registry микрофронтендов, генератор проектов, оркестрация нескольких dev-серверов, другие сборщики, sandbox плагинов, HMR конфигурации Chef, автоматическое скачивание типов remote, собственный federation runtime, собственный DI-контейнер. Автоматическую генерацию federation-типов также отключаем в MVP; обычные TS-типы самого Chef обязательны.

Антицели: бесконтрольный config merge, импорт сборщика ради --help, неявное сканирование node_modules, автоматическое добавление всех зависимостей в shared, публичный доступ к изменяемым внутренностям ядра.

## Пакеты и зависимости

Названия пакетов рабочие, доступность npm scope не проверялась.

- @micro-chef/core: контракты и механизм загрузки конфигурации, граф плагинов, registry команд, сессия выполнения, ошибки. Не зависит от Rsbuild, MF2 или CLI-парсера.
- @micro-chef/cli: executable chef, bootstrap аргументов, help, коды завершения и сигналы процесса. Зависит от core.
- @micro-chef/rsbuild: встроенный Chef-плагин с командами build/dev/preview и типизированной точкой расширения Rsbuild. Зависит от core и @rsbuild/core.
- @micro-chef/federation: Chef-плагин, подключающий @module-federation/rsbuild-plugin через точку расширения rsbuild. Зависит от контракта rsbuild и core.
- micro-chef: пользовательский facade с defineConfig/definePlugin и стандартным пресетом; предоставляет bin chef через CLI. Конфигурацию достаточно импортировать из micro-chef.

Это monorepo packages/* плюс examples/* и интеграционные fixtures. Абстракции остаются в владеющем пакете; общий utils-пакет не создаём. Стандартный пресет пока модуль facade, а не отдельный пакет. По уточнению пользователя React входит в стандартный backend: @rsbuild/plugin-react — runtime-зависимость @micro-chef/plugin-rsbuild, лениво подключаемая при build/dev. Проект не устанавливает и не регистрирует сборочный React-плагин; react/react-dom остаются зависимостями приложения. С 2026-12-08 аналогично встроены @rsbuild/plugin-sass и @rsbuild/plugin-typed-css-modules со стандартными настройками: build/dev компилируют Sass/SCSS и создают декларации рядом с импортированными CSS Modules. Остальные Rsbuild-плагины подключаются явно.

## Владение схемой и типами конфигурации

Полная ChefConfig и ResolvedChefConfig, defaults, schema-aware merge и runtime-валидация принадлежат facade micro-chef. Он статически объединяет общие поля с типами rsbuild/federation, предоставляемыми соответствующими пакетами. defineConfig экспортируется отсюда. Расширяемой регистрации схем от плагинов в MVP нет.

Core предоставляет generic ConfigLoader<TInput, TResolved> и Session<TResolved>, принимает внедрённый resolver и не импортирует backend-типы. CLI — функция runCli с переданными preset/resolver; executable из facade связывает её с полной схемой. Перед setup facade проверяет форму исходного конфига и metadata плагинов; после parsing команды применяет её CLI overrides, окончательно нормализует и проверяет результат.

Общий контекст сторонней команды гарантирует только общие поля root/command/mode/app и session API. Доступ к полной конфигурации Chef типизируется через type-only export facade; runtime-зависимость core от facade не возникает. Backend-пакеты определяют и используют собственные секции конфигурации через локальные контракты. Статическая композиция facade проверяет совместимость этих контрактов при сборке пакетов.

## Пользовательская конфигурация

Пример проектируемого API, не существующий код:

```ts
import { defineConfig } from "micro-chef";
import { diagnostics } from "./tools/diagnostics";

export default defineConfig({
  app: { scope: "admin", name: "catalog", entry: "./src/index.ts" },
  server: { port: 3001, host: "localhost" },
  output: { dir: "dist", assetPrefix: "auto" },
  federation: {
    exposes: { "./mount": "./src/mount.ts" },
    remotes: ["@admin/widgets"],
    shared: {},
  },
  plugins: [diagnostics({ verbose: true })],
});
```

app.scope и app.name — обязательные части публичного имени @scope/name. Scope/name содержат строчные ASCII буквы, цифры, дефис и underscore; начало — буква/цифра. Внутренний контейнер MF использует hex-кодирование публичного имени, сохраняя уникальность и допустимость JS identifier. Remotes — массив scoped имён или объектов с обязательным name и необязательным entry; имя разрешается в /scope-name/mf-manifest.json, entry переопределяет root-relative путь или абсолютный HTTP(S) URL. Дубликаты запрещены. По уточнению пользователя верхнеуровневый basePath по умолчанию пустой (корень), независимо от scope/name; явный префикс не требует trailing slash. Dev/output assetPrefix=auto сохраняют origin загруженного entry; HTML publicPath отдельно задаётся от basePath, чтобы вложенные URL не ломали скрипты/CSS. Собственный base задаётся basePath или нативным override через rsbuild.configure; deployment routing на одном origin настраивает внешний сервер. Подробности согласованного изменения: [Scoped federation](2026-12-01-scoped-federation-design.md). Роль выводится из exposes/remotes: разрешены обе стороны. federation можно отключить значением false. app.entry по умолчанию ./src/index.ts; server.port=3000, host=localhost; output.dir=dist; assetPrefix=auto. Federation manifest включён явно. shared по умолчанию пустой: пользователь явно задаёт общие зависимости и требования к версиям/singleton.

Поддерживается default export объекта или async-функции ({ command, mode, root }) => config. В MVP файл chef.config.ts обязателен для проектных команд; встроенные --help и --version работают без него. defineConfig даёт типы, но не заменяет runtime-валидацию. Ошибка содержит путь поля и источник настройки. Неизвестные верхнеуровневые поля отклоняются. Конфигурация сторонних плагинов передаётся в их фабрики, без расширения глобальной schema.

Пути вычисляются от root проекта. --root имеет приоритет; иначе корень — cwd; --config разрешается относительно root и не меняет его неявно. Не ищем настройки в родительских каталогах. config загружается один раз за процесс; его изменение требует перезапуска CLI, что явно отражено в документации. Загружаем TS через Bun, без второго transpiler в MVP.

mode по умолчанию development для dev и production для build/preview, может быть переопределён --mode. Он передаётся отдельно от имени команды. Приложению публикуются только env с префиксом PUBLIC_; секретные env не сериализуются в bundle или ошибки. По уточнению пользователя CLI загружает env до импорта chef.config.ts для всех проектных команд. Файлы читаются из root: .env → .env.local → .env.<mode> → .env.<mode>.local, последние побеждают; существующие переменные процесса, включая пустые, имеют высший приоритет. Dotenv и dotenv-expand обеспечивают парсинг и подстановки; Core и Rsbuild не читают файлы окружения. Значения доступны в process.env до конца сессии, затем CLI удаляет добавленные им значения, если команда их не изменила. Rsbuild публикует только PUBLIC_* из подготовленного окружения. Mode local зарезервирован. Отсутствующие файлы допустимы; прочие ошибки чтения явные. Standalone-сервер получает окружение при запуске и не включает build-time env в артефакт.

Последующее согласованное расширение: до конфига вызывается необязательный `chef.env.ts` с async `EnvLoader`, которому доступны mode/command/root/signal. Результат Record<string, string> имеет приоритет выше локальных файлов и shell; CLI валидирует и восстанавливает слой при cleanup. Это отдельный ранний контракт, не ChefPlugin. См. [дизайн удалённых env](2026-12-01-remote-env-design.md).

## Пресет и композиция

Стандартный пресет добавляет rsbuild, затем federation, если federation !== false. Плагины пользователя добавляются после раскрытия пресета; один id не может встречаться дважды. Заменять стандартные плагины по совпадению имени запрещено. Явный `preset` заменяет стандартный; `preset: {}` отключает его. Пресет может наследовать одного родителя через `extends`.

Порядок настроек: внутренние defaults → пользовательские поля Chef → явно переданные CLI overrides. Слияние schema-aware: объекты по известным полям, массивы заменяются, undefined не затирает значение. CLI override применяется только к реально поддерживаемым опциям команды.

Расширенные настройки доступны через rsbuild.configure(config, context), синхронный или async callback. Это явно специфичный для backend API с Rsbuild-типами, не часть core. Pipeline: адаптер строит config из Chef → последовательные Rsbuild contributors → пользовательский configure → финальная проверка инвариантов. Пользовательский callback может менять native настройки, но не обходить явные CLI overrides и не удалять/дублировать управляемый MF-плагин. Инварианты MVP: root, выбранные mode/порт/host из CLI, корневой output.dir, имя federation и единственная регистрация MF-плагина. Корень вывода задаётся только через output.dir или --out-dir; normalized Rsbuild roots (включая environments) и Rspack output.path должны совпадать с ним после разрешения относительно root. Это проверяется до очистки и записи assets, в том числе после native hooks. Внутренние пути JS/CSS остаются настраиваемыми. Конфликт — ошибка, не молчаливое исправление. При добавлении новых защищённых полей они документируются.

## Контракт Chef-плагина

Эскиз API:

```ts
export default definePlugin({
  id: "acme:diagnostics",
  apiVersion: 1,
  requires: [],
  setup(api) {
    api.commands.register({
      name: "diagnostics",
      description: "Проверить настройки проекта",
      options: { verbose: { type: "boolean", default: false } },
      load: () => import("./command"),
    });
  },
});
```

Команда экспортирует run(ctx, options): Promise<void>. options выводятся из декларации опций. MVP поддерживает boolean/string/number, default, required и описание; без произвольных вложенных subcommands и позиционных аргументов. Имя команды — один токен, например acme:inspect. Встроенные build/dev/preview и глобальные flags зарезервированы. Таблица владельцев встроенных команд принадлежит CLI и передаётся в createRegistry как ReadonlyMap<string, string>; Core применяет её одинаково к именам и aliases, не зная конкретного backend. Без таблицы Core не резервирует имена сборочных команд. Выбор CLI overrides по владельцу остаётся политикой CLI. Повторное имя/alias — ошибка с обоими владельцами; никаких last-wins.

setup синхронен и предназначен только для регистрации: команды, typed extensions и command lifecycle hooks. Запуск серверов, тяжёлые импорты и сетевые обращения в setup запрещены контрактом. Асинхронная работа находится в handler/contributor. Регистры закрываются после setup; изменения во время выполнения отклоняются.

requires — обязательные id; отсутствие/цикл — ошибка до исполнения setup. Дополнительно before/after — ограничения порядка между присутствующими плагинами, отсутствующий optional target игнорируется. Стабильная топологическая сортировка сохраняет исходный порядок для несвязанных плагинов. apiVersion с неподдерживаемым major отклоняется до регистрации; version самого npm-пакета не используется как версия протокола.

Для расширения backend используется типизированный ExtensionPoint<T>, определённый пакетом @micro-chef/rsbuild, и api.extensions.contribute(point, contributor). Core хранит и вызывает contributions, но не знает T=RsbuildConfig. Federation requires=['chef:rsbuild'] и регистрирует contributor в этой точке. Rsbuild вызывает contributions только при выполнении своей команды. Это единственный механизм backend-расширения MVP; общая service locator-система не нужна.

Rsbuild-плагины передаются в нативную конфигурацию через configure или contributor. Они не получают реестр Chef-команд. Chef-плагины и federation runtime plugins — разные уровни API; второй не переизобретаем.

## Запуск CLI и сессия команды

1. Bootstrap разбирает только глобальные --root, --config, --mode, --help, --version, оставляя аргументы команды для следующего этапа.
2. chef --version и chef --help работают без выполнения проектного конфига и показывают встроенные команды. chef help --project явно загружает проект и выводит весь реестр. chef <command> --help также загружает config/setup, но не handler или Rsbuild. Help поясняет это различие.
3. Загружаем локальные env из root в process.env, затем необязательный chef.env.ts поверх окружения, затем config, раскрываем стандартный пресет, проверяем plugin metadata и граф, исполняем setup, закрываем registry.
4. Выбираем команду, валидируем её опции и конфигурацию Chef, формируем immutable resolvedConfig. Неизвестные команды/flags отклоняются до импорта handler.
5. Создаём command session: logger, root, command, mode, config, AbortSignal, onDispose. Последовательно исполняем beforeCommand hooks и lazy handler.
6. После успеха выполняем afterCommand; при ошибке — onCommandError; затем всегда cleanup. Ошибка hook не затирает исходную ошибку, cleanup остальных ресурсов продолжается.

Проектные help вызывают пользовательский TS-config: его произвольные side effects Chef не может запретить. --help без загрузки проекта нужен именно для независимого диагностического пути.

Ресурсы регистрируются через ctx.onDispose сразу после создания; cleanup идемпотентен и выполняется в обратном порядке. Dev/preview handler держится до abort или ошибки сервера. SIGINT/SIGTERM обрабатывает только CLI; core не вызывает process.exit и не устанавливает глобальные signal handlers. На первый сигнал abort, затем cleanup с лимитом 5 секунд; повторный сигнал или истечение лимита принудительно завершает CLI. Exit codes: 0 успех, 1 execution, 2 usage/config, 130 SIGINT, 143 SIGTERM. Ошибка cleanup при обычном завершении даёт код 1.

## Поведение встроенных команд

build: lazily импортирует Rsbuild/MF, создаёт instance, собирает production assets в output.dir и завершается. Watch не входит в MVP. Файл chef.config.ts не подменяется скрытым rsbuild.config.ts.

dev: запускает Rsbuild dev server с MF manifest и доступными exposes. Если указанный порт занят — ошибка, без автоматического выбора другого порта: адреса remotes должны оставаться стабильными. Локальный HMR приложения отдаём Rsbuild; сквозной HMR всех remote/host не обещаем. Изменения remote при необходимости проверяются перезагрузкой host.

Дополнение 2026-12-08: при `CHEF_REACT_SCAN=1` и итоговом режиме Rsbuild
development dev подключает локальный React Scan до React через HTML. Build
и preview игнорируют флаг. Core и ChefConfig не расширяются; CSP сохраняется.
[Подключение и ограничения](../../CONFIGURATION.md#react-scan).

preview: обслуживает уже собранный output.dir; не запускает сборку автоматически. Отсутствующий/пустой dist — понятная ошибка. Это локальная проверка production build, не production server. Порт также фиксирован.

Build также принимает `--proxy-remotes`: сохраняет прокси из federation remotes в серверной сборке, см. [контракт](2026-12-02-build-remote-proxy-design.md).

`chef build --rsdoctor` включает opt-in анализ клиентской сборки и автономный
HTML-отчёт; в dev/preview флаг недоступен. См. [контракт Rsdoctor](2026-12-02-rsdoctor-design.md).

Поддерживаем flags --port/--host у dev/preview; общий --mode; --out-dir у build/preview. Dev не принимает out-dir. Доступ извне и CORS не включаются глобальным wildcard. Интеграционный пример host/remote явно настраивает разрешённый origin через rsbuild.configure. Пользовательские deployment URL задаются через assetPrefix и remotes; Chef не переписывает production endpoints из локальных адресов.

## Ошибки, доверие и совместимость

Конфигурация и плагины — доверенный исполняемый код из проекта. Никаких обещаний sandbox. Зависимости явно устанавливает пользователь; Chef не скачивает плагины самостоятельно. По умолчанию ошибка короткая с именем команды/плагина; --debug включает stack, но не дамп env/config целиком.

До релиза фиксируем совместимый набор версий Bun/Rsbuild/MF2 в workspace и CI. Независимые major обновления backend не должны менять core API. Публичные Rsbuild-типы остаются только в backend-specific exports. CLI и встроенные пакеты в MVP выпускаются согласованным набором версий; сторонние плагины объявляют peer dependency на core и apiVersion=1.

## Проверки и критерии приёмки

- Unit: config defaults/CLI precedence/paths/unknown fields; plugin graph (missing/cycle/stability), дубликаты команд, apiVersion, parsing options, последовательность hooks и cleanup после ошибок/сигналов.
- Интеграция CLI: запуск реального bin под Bun; --help/--version из пустой папки; проектный help видит стороннюю команду; сторонняя команда выполняется без загрузки/создания Rsbuild; неверный config/flag возвращает код 2.
- Интеграция backend: build создаёт assets и manifest; dev/preview отвечают HTTP; занятый порт и отсутствующий dist дают ошибку; завершение освобождает порт; повторный запуск проходит.
- Browser smoke: независимо собранные host+remote; host импортирует exposed функцию и показывает её результат в dev и в preview после build. Проверить реальные browser requests, CORS и asset URLs, а не только наличие manifest.
- Smoke упакованного facade в чистом fixture после pnpm install: доступен bin chef, корректны exports и declaration files, запускается под Bun. Установку зависимостей выполняет pnpm, Bun lockfile отсутствует.

Не тестируем чужую реализацию MF2 исчерпывающе; проверяем наши настройки, wiring и публично обещанные сценарии.

## Что остаётся исполнителю

Выбор лёгкого CLI parser, schema-validator (либо небольших собственных функций), структуры внутренних файлов, формата сборки пакетов и способа browser smoke. До добавления зависимостей проверить актуальную документацию. Конкретные версии и API shutdown/портов/env/manifest/type-generation проверить по выбранным версиям перед реализацией; приведённые эскизы — проектируемый API Chef.

## Источники

Проверено через Context7 2026-12-01:

- Rsbuild JavaScript API: https://github.com/web-infra-dev/rsbuild/blob/main/website/docs/en/api/javascript-api/core.mdx
- Rsbuild instance API: https://github.com/web-infra-dev/rsbuild/blob/main/website/docs/en/api/javascript-api/instance.mdx
- Официальная MF/Rsbuild integration: https://github.com/module-federation/core/blob/main/apps/website-new/docs/en/integrations/build-tool/rsbuild.mdx

Rsbuild поддерживает программные build/startDevServer/preview. MF предоставляет pluginModuleFederation из @module-federation/rsbuild-plugin. Проверен набор Bun 1.4.5 / Rsbuild 2.3.7 / MF Rsbuild plugin 2.9.5 на macOS arm64: build/dev/preview, Chromium host/remote, tarballs вне workspace. Удалённый CI не запускался.

## Уточнения проверенной реализации

- Выходной каталог проверяется по реальным путям существующих предков, включая symlink; внешние каталоги, root и каталог, содержащий source entry, запрещены. Проверка повторяется для native output перед компиляцией.
- ContributionContext Rsbuild предоставляет protectPlugin(plugin, validateNative?). Это backend-specific защита обязательных плагинов; MF-модуль регистрирует свою проверку, ядро и адаптер Rsbuild не импортируют MF. Native validator выполняется в post onBeforeCreateCompiler после зарегистрированных hooks. Это не sandbox произвольного доверенного кода.
- Context пользовательских configure/contributors не раскрывает registry и внутренние CLI overrides.
- Options сторонней команды неизменяемы и не смешиваются с CLI overrides сборочных команд.
- CommandDefinition параметризован типом конфигурации для отдельно экспортируемых typed handlers.
- Bin запускает Bun с --no-env-file: .env и custom mode выбирает CLI до импорта конфига; глобальные help/version обходят env и конфиг.
- CORS по умолчанию {origin:[]}, чтобы upstream MF-плагин не добавлял wildcard.

## Типы микрофронтов

Последующее расширение включает типы remotes/exposes при dev/build, `CHEF_TYPES_DISABLED` и отдельную команду `chef types`. Относительные entry разрешаются для скачивания через выбранный пользователем `federation.typesOrigin`. Это заменяет первоначальное ограничение MVP без federation-типов. См. [контракт типов](2026-12-01-federation-types-design.md).

## Управляемая CSP

Согласованное расширение: security.csp задаёт allowlist CSP через типизированные
директивы, поддерживает пресеты, reportOnly и отключение. Политика применяется
к документу host; remotes не расширяют её автоматически. Production-политика
сохраняется в серверном build snapshot; dev-исключения ограничены CSS/HMR.
Полный контракт и уточнение worker-src — [дизайн CSP](2026-12-02-csp-design.md).
