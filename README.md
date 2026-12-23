# Микро Шеф (Micro Chef)

Модульный CLI для микрофронтендов на Rsbuild и Module Federation 2. Проект описывает настройки в `chef.config.ts`; стандартный пресет собирает техническую конфигурацию и предоставляет `chef build`, `chef dev`, `chef preview`. Chef-плагины могут добавлять собственные команды.

MVP реализован. Пакеты ещё не опубликованы; имена `@micro-chef/*` рабочие. Проверенный локально стек: Bun 1.4.5, pnpm 12.25.1, TypeScript 7.0.2, Rsbuild 2.3.6, MF-плагин 2.9.4, macOS arm64.

## Сайт документации

Полное руководство на Starlight находится в [website](website/src/content/docs/index.md):
начало работы, конфигурация, команды, жизненный цикл, Federation, сервер,
размещение и разработка плагинов. Для сайта нужен Node ≥22.23.4.

```sh
pnpm docs:dev
pnpm docs:build
pnpm docs:preview
pnpm docs:check
```

`docs:build` создаёт статический сайт в `website/dist`; `docs:check` проверяет
ссылки, якоря, поиск и мобильное меню в Chromium. Подробнее —
[разработка документации](website/src/content/docs/contributing/documentation.md).

## Разработка репозитория

Нужны Bun 1.4.5, pnpm 12.25.1 и Node.js 22 (≥22.18), 24 (≥24.11) или ≥26 для pnpm/инструментов (CLI Chef выполняется под Bun).

```sh
pnpm install --frozen-lockfile
pnpm build:packages
pnpm typecheck
pnpm test
pnpm exec playwright install chromium
pnpm test:browser
pnpm verify:package
```

`pnpm check` выполняет полный набор, включая форматирование и упаковку. В pnpm-workspace.yaml сохранён release-age порог 1440 минут с исключениями только для закреплённых версий начального графа зависимостей. Turborepo сам собирает зависимости перед проверками: subprocess-тесты и примеры используют `dist`, unit-тесты — исходники. На Linux для Chromium могут понадобиться системные зависимости: `pnpm exec playwright install --with-deps chromium`.

Оба примера можно запустить одним `pnpm dev` через Turborepo. Или в двух терминалах:

```sh
pnpm --filter @micro-chef-example/remote dev
pnpm --filter @micro-chef-example/host dev
```

Откройте `http://127.0.0.1:3000/`: host загрузит модуль remote с порта 3001. Для production preview сначала выполните `build` для обоих примеров, затем `preview` в отдельных терминалах. [Подробнее о примерах](examples/README.md).

## Инструменты

- **Bun** — runtime, тесты и единственный форматтер (`pnpm format`, `pnpm format:check`). В закреплённом Bun 1.4.5 есть `bun fmt`; команды `bun lint` в проверенном бинарнике нет.
- **Biome** — только линтер (`pnpm lint`); его форматтер отключён. Правила требуют блоков у условий и циклов. Prettier удалён.
- **pnpm** — зависимости и workspace, единственный lockfile.
- **Turborepo** — порядок сборки пакетов, кеш JS/declarations, typecheck и unit-тестов. `pnpm build` собирает пакеты из `packages/*`. Интеграции, браузеры и установка tarballs не кешируются. App dev/build передают shell-переменные `PUBLIC_*`; дополнительные переменные для конфигурации разрешаются явно в `turbo.json`.
- **tsdown 0.23.7** — сборка всех пакетов в ESM и выпуск `.d.ts`; общие настройки в `tsdown.config.ts`, entry points — в scripts пакетов. Зависимости остаются внешними, динамические импорты сохраняют ленивую загрузку.
- **TypeScript** — отдельная проверка типов (`tsc --noEmit`).
- **Zod** — runtime-валидация `chef.config.ts`: ошибки содержат путь поля, а не дамп входных значений.
- **Commander** — глобальные и командные options, типы значений и справка. Плагины регистрируют команды через независимый контракт Core.

Команда CLI — `chef`, конфигурация — `chef.config.ts`, необязательный загрузчик окружения — `chef.env.ts`. Публичный API импортируется из `@micro-chef/cli`; пакеты используют scope `@micro-chef`, типы — префикс `Chef`, переменные окружения CLI — `CHEF_`. Старые имена не поддерживаются.

`chef create my-app` создаёт проект из общего GitLab-репозитория HBS-шаблонов
без существующего конфига и запускает `pnpm install`. Доступ — через `GL_TOKEN`,
адрес — `--repository` или `CHEF_TEMPLATES_REPOSITORY` (встроенный дефолт пока
пустой). Для подпапки репозитория задайте `--templates-path tools/templates`
или `CHEF_TEMPLATES_PATH`. [Формат шаблонов и параметры](docs/CREATE.md).

## Логи

`NODE_ENV=production` включает JSON по одной строке на событие (поля ECS):
запросы, статусы, длительность, request ID, ошибки и stack trace — в stdout/stderr
контейнера. В development вывод читаемый, с цветами в TTY. Reporter выбирает формат
по текущему `NODE_ENV` при каждом событии; `--mode` его не переключает. HTTP-логи не включают query, заголовки
или тела запросов. [Контракт и примеры](docs/LOGGING.md#формат-окружения-и-http).

Текст сообщений Micro Chef, справка и ошибки конфигурации — на русском; метки статуса — INFO, SUCCESS, WARN, ERROR, DEBUG. Единый логгер на Consola используется CLI, Chef-плагинами, Rsbuild и инфраструктурной консолью Rspack:

```text
INFO @admin/catalog › ◆ Micro Chef · v0.1.0
    DEV · Сервер разработки готов

    Приложение: @admin/catalog
    Режим: development
    Адрес сервера: http://localhost:3000/
    HMR: включён

    Бекенды
    /api/* → http://localhost:8080/*

    Фронтенды
    @admin/widgets → https://apps.example.com/widgets/*
```

Сводки build/dev/preview показывают режим, адреса, маршруты backend и remote
и прямые подключения. Preview берёт их из сборки;
общий успех build появляется после сборки клиента и сервера. Секретные части URL
скрываются, длинные адреса не обрезаются.

Цвета включаются для интерактивного терминала. В CI, pipe и при `NO_COLOR` вывод обычный, без ANSI и анимации. Ошибки/предупреждения идут в stderr, обычные события — в stdout. `--debug` включает подробности и полную цепочку источников; обычно префикс содержит только уровень и имя приложения. Help/version выводятся без префикса.

Чтобы увидеть порядок плагинов, причины пропусков и изменения полей после
каждого трансформера, добавьте `--debug` к проблемной команде, например
`chef build --debug`. [Как читать трассировку](website/src/content/docs/operations/logging.md#трассировка-команды).

В плагинах используйте `ctx.logger.info`, `warn`, `error`; дополнительно доступны `debug`, `success`, `child` у стандартного логгера. Для собственного экземпляра есть `createChefLogger` из `@micro-chef/cli` или `@micro-chef/core`. Rsbuild-плагины используют `api.logger`. Настройка Rsbuild `logLevel` сохраняет действие, включая сводку файлов и адреса серверов.

Служебные статусы сборщика переведены, исходные code frames и произвольная диагностика сторонних плагинов сохраняются без изменения. Вызовы `console.log/info/warn/error/debug` стороннего кода проходят через общий логгер во время работы CLI/сервера; прямые записи в stdout/stderr не перехватываются. [Устройство логгера](docs/LOGGING.md).

## Windows

Windows x64 — обязательная целевая платформа. Нужны Bun 1.4.5, pnpm 12.25.1 и Node.js для инструментов. Команды одинаковы в PowerShell и cmd:

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @micro-chef-example/host exec chef diagnostics --verbose
pnpm dev
```

WSL и Git Bash для этих команд не требуются по устройству CLI. pnpm создаёт `chef.cmd` и `chef.ps1`; package smoke проверяет оба launcher, включая запуск из каталога с пробелами. CI на `windows-2025` выполняет сборку, типы, lint, integration/browser и packaging. До первого успешного Windows CI запуск на этой ОС остаётся неподтверждённым.

Для штатной остановки сервера используйте Ctrl+C. Принудительное завершение через Task Manager или process.kill не гарантирует cleanup. POSIX-тесты доставки SIGINT/SIGTERM запускаются только на Linux/macOS; логика обработчиков проверяется отдельно на всех ОС.

Ошибка `ERR_PNPM_TARBALL_HTTP_STATUS` с HTTP 404 из корпоративного Nexus означает недоступный tarball в registry. Поддержка Windows эту ошибку не исправляет; сначала должна успешно завершиться установка зависимостей.

## Конфигурация проекта

После подключения локального пакета `@micro-chef/cli`:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "admin", name: "catalog" },
  dev: { port: 3001 },
  server: { port: 3001 },
  backends: [{ from: "/api", to: "http://localhost:8080" }],
  federation: {
    devOrigin: "https://apps.example.com",
    exposes: { "./mount": "./src/mount.ts" },
    remotes: [
      "@admin/widgets",
      { name: "@admin/reports", entry: "/custom/reports/mf-manifest.json" },
    ],
    shared: {},
  },
});
```

- `app.scope` и `app.name` обязательны, в том числе при `federation: false`. Публичное имя — `@scope/name`; значения содержат строчные латинские буквы, цифры, дефис или underscore и начинаются с буквы/цифры. Entry по умолчанию `./src/index.ts`.
- `remotes: ["@admin/widgets"]` в production подключает `/admin-widgets/mf-manifest.json` на текущем origin; в dev источник задаётся через `federation.devOrigin` и используется локальный прокси. Remote должен быть доступен под `/admin-widgets`: через `basePath` при preserve ingress или `CHEF_APP_PREFIX` при strip ingress. Для remote в корне другого сервера укажите объект с `entry: "http://localhost:3001/mf-manifest.json"`. Объект `{ name: "@admin/widgets", attributes: { name: "widgets" } }` без `entry` использует тот же путь, что и строка `"@admin/widgets"`. Явный `entry` переопределяет полный путь до manifest; допускается путь от `/` или абсолютный HTTP(S) URL. Дубликаты имён и пути относительно страницы отклоняются. Путь entry должен заканчиваться на `.json` (query string допустим): так MF 2.9.4 распознаёт manifest. Импорт expose `./mount`: `import("@admin/widgets/mount")`.
- `basePath` по умолчанию `""`: приложение открывается из корня сайта. Для размещения под префиксом задайте верхнеуровневый `basePath: "/demo/shell"`; завершающий `/` не требуется и нормализуется в конфигурации. Это не зависит от `app.scope`/`app.name`. В dev, preview и standalone production работают адрес префикса и вложенные SPA-маршруты без принудительного добавления слеша. Пути состоят из ASCII букв, цифр, `_`, `-` и точек внутри сегментов; query, fragment и переходы `..` запрещены.
- Нативный `dev.assetPrefix` Rsbuild (настраивается через `rsbuild.configure`) и Chef `output.assetPrefix` по умолчанию `auto`: runtime-чанки загружаются относительно entry, сохраняя origin remote. Для скриптов и CSS в HTML CLI отдельно использует путь от корня с учётом `basePath`, чтобы вложенный URL страницы не менял адрес assets. Для другого сервера в dev задайте `entry: "http://localhost:3002/admin-widgets/mf-manifest.json"` — в `chef dev` запросы автоматически проходят через локальный прокси. Для прямого доступа между origin в preview/production настройте CORS remote; `chef build --proxy-remotes` включает такой же прокси в сервере сборки. Явные assetPrefix сохраняются; их соответствие месту размещения обеспечивает проект.
- Scoped имя используется в импортах и логах; контейнер MF сохраняет прежнюю схему `scope_name`: `@` удаляется, `/` и все `-` заменяются на `_`. Коллизии имён приложения и remotes отклоняются. [Совместимость и миграция](docs/DEPLOYMENT.md#имена-контейнеров-module-federation).
- `dev.host/port` — адрес `chef dev`; `server.host/port` — адрес production-сборки и её preview. Каждая секция независимо получает `localhost:3000`. Выбор зависит от команды, а не `mode`; `--host/--port` переопределяют адрес запускаемой команды. Занятый порт вызывает ошибку. Для прежнего нестандартного dev-адреса добавьте `dev`: значения из `server` больше не наследуются. [Правила и пример](docs/CONFIGURATION.md#адреса-dev-и-production).
- `server.modules`: серверные модули из пресетов и приложения; списки наследуются и дополняются, локальный `chef.server.ts` подключается последним. [Подключение middleware из пресета](docs/SERVER.md#серверные-модули-пресетов).
- `security.csp`: `true` включает ограничивающую CSP; объект с `directives` разрешает внешние источники по типам ресурсов. Поддерживаются пресеты и `reportOnly`; без поля CSP не добавляется. [Контракт и примеры](docs/CONFIGURATION.md#content-security-policy).
- `backends`: массив HTTP/WebSocket-прокси `{ from, to }` для dev, preview и standalone production. Например, `/api/users?q=1` → `http://localhost:8080/users?q=1`. WebSocket upgrade поддерживается автоматически, без отдельного флага. Префикс `from` заменяется путём из `to`, не зависит от `basePath`; побеждает самый длинный префикс. Подробности — [SERVER.md](docs/SERVER.md#backend-прокси).
- `attributes` в корне конфига хранит общие строковые метаданные для трансформеров и плагинов. У `app`, объектов `federation.remotes` и элементов `backends` есть свои независимые словари. [Примеры](docs/CONFIGURATION.md#атрибуты-фронтов-и-бэкендов).
- `output`: dir `dist`, assetPrefix `auto`. Каталог вывода должен находиться внутри root с учётом symlink, отличаться от root и не содержать source entry. Задавайте корневой каталог через `output.dir` или `--out-dir`; изменение корня через `rsbuild.configure` или нативные плагины отклоняется до сборки. Пути JS/CSS внутри этого каталога остаются настраиваемыми с учётом резервов server provider. [Ограничения output](docs/CONFIGURATION.md#итоговая-конфигурация-и-каталог-сборки).
- `public/` в root проекта — статические файлы без обработки. Dev раздаёт их с учётом `basePath`, build копирует содержимое в `output.dir`, preview и production читают файлы из сборки. Например, `public/logo.svg` доступен как `/logo.svg` или `/demo/shell/logo.svg` при `basePath: "/demo/shell"`. [Подробнее](docs/SERVER.md#статические-файлы-public).
- `federation: false` отключает MF. Включённый MF создаёт `mf-manifest.json`; типы exposes генерируются при наличии `tsconfig.json`, а типы remotes скачиваются автоматически.
- `federation.runtimePlugins`: пути или `[путь, options]` для runtime-плагинов MF; подключаются после встроенных плагинов Chef. [Формат и наследование](docs/CONFIGURATION.md#runtime-плагины-federation).
- `shared` задаётся явно. React, Sass и генерация типов CSS Modules встроены в стандартный backend. При `dev`/`build` файлы `.scss`/`.sass` компилируются автоматически; рядом с импортированными `.module.css`, `.module.scss` и `.module.sass` создаются `.d.ts` с именами классов. Устанавливать эти Rsbuild-плагины в приложение не нужно.
- Допускается async factory `defineConfig(async ({ root, command, mode }) => ({ ... }))`.
- `preset` — один пресет конфигурации; он может наследовать другого через `extends`. Без поля подключается стандартный пресет с Rsbuild, Elysia и MF (кроме `federation: false`). `preset: {}` отключает стандартный набор.
- `plugins` — дополнительные Chef-плагины к выбранному пресету. Все плагины проходят общий граф зависимостей и проверку конфликтов. Дополнительные поля верхнего уровня отклоняются.

Пути вычисляются от `--root` или cwd. `--config` задаёт файл относительно root, не меняет root и не запускает поиск в родительских папках. Конфигурация загружается один раз, её изменение требует перезапуска Chef.

## Runtime-конфигурация

`runtimeConfig: { apiUrl: "APP_API_URL" }` явно публикует выбранные env **запуска**.
Фронт читает их синхронно через `getRuntimeConfig()` из `@micro-chef/runtime`:
настройки приходят внутри JS без отдельного запроса, в том числе в remotes без HTML.
Одна сборка работает с разными ConfigMap без пересборки; изменение env требует rollout и новой загрузки страницы.
[Контракт и пример Kubernetes](docs/RUNTIME-CONFIG.md).

## Feature deploy

Одна сборка может работать под разными префиксами стенда без пересборки.
При запуске задайте `CHEF_DEPLOYMENT_PREFIX`, например `/feature-42`.
Стандартный Chef автоматически учитывает его в HTML и root-relative remotes.
Для собственного API из host и remotes без HTML используйте
`appUrl("/api/menu")` из `@micro-chef/runtime`. При strip ingress задайте
`CHEF_APP_PREFIX=/demo-layout` при запуске и оставьте `basePath` пустым;
при preserve ingress задайте `basePath: "/demo-layout"` без APP_PREFIX.
`basePath` монтирует и пользовательские маршруты Elysia.
Внешний роутер снимает оба внешних префикса перед передачей запроса Chef.
[Контракт, примеры и ограничения](docs/DEPLOYMENT.md).

## Команды

| Команда               | Назначение                            | Опции                                        |
| --------------------- | ------------------------------------- | -------------------------------------------- |
| `chef build`          | Собрать production assets             | `--out-dir`, `--proxy-remotes`, `--rsdoctor` |
| `chef dev`            | Запустить dev server                  | `--port`, `--host`                           |
| `chef preview`        | Обслуживать существующую сборку       | `--port`, `--host`, `--out-dir`              |
| `chef types`          | Обновить типы проекта и API-клиенты   | `--exclude env,openapi,css,mf`               |
| `chef openapi`        | Сгенерировать API-клиенты из backends | — (плагин `@micro-chef/plugin-openapi`)      |
| `chef help --project` | Показать команды проекта и плагинов   | загружает конфигурацию                       |

Общие опции: `--root`, `--config`, `--mode`, `--target`, `--help`, `--version`, `--debug`. Глобальные `--help`/`--version` работают без проекта; `chef <command> --help` исполняет конфигурацию и setup плагинов, но не handler или сборщик. Preview сам не собирает проект.

Опциональный [OpenAPI-плагин](docs/OPENAPI.md) использует Kubb, вычисляет URL
схемы callback от backend и пишет результат в заданный `outputDir`. Генерация
работает отдельной командой и автоматически перед dev/build. Faker, React Query
и MSW включаются по зависимостям приложения.

`chef build --rsdoctor` включает анализ клиентской сборки и создаёт автономный
HTML-отчёт `.rsdoctor/rsdoctor-report.html` в корне проекта. Его можно открыть
в браузере после завершения команды; браузер автоматически не запускается.
Отчёт хранится отдельно от обычного `dist` и не отслеживается Git. Без флага
Rsdoctor не загружается. Для `dev` и `preview` флаг недоступен.
Используется brief-режим: статистика сборки без просмотра исходного кода.

`--mode` выбирает `.env.<mode>`: по умолчанию `development` для dev и storybook, `production` для остальных команд. Имена `development`/`production` также определяют режим компилятора; пользовательский mode, например `staging`, сохраняет development-компиляцию для dev и production для build/preview.

`--target standalone|kubernetes` выбирает назначение независимо от `--mode`.
По умолчанию — `standalone`. Например, `chef build --mode staging --target kubernetes`.
Фабрика конфига, `configTransformers` и `chef.env.ts` получают `context.target`;
backend-адреса фиксируются при сборке. [Пример трансформера](docs/CONFIGURATION.md#назначение-сборки-target).

Для remote без собственной страницы можно подключить [`@micro-chef/plugin-kubernetes-entry-point`](docs/CONFIGURATION.md#точка-входа-для-kubernetes).
Он действует только при `chef build --mode prod --target kubernetes`.
Для управления доступом к странице и типам при запуске standalone используйте
[`@micro-chef/server-entry-point`](docs/SERVER.md#доступ-к-точке-входа-и-типам).

CLI читает env из root проекта **до импорта `chef.config.ts`** для всех проектных команд, включая preview и команды плагинов. Значения доступны через `process.env` в конфиге, его импортах и серверных обработчиках. Приоритет локальной загрузки env: окружение процесса (включая пустые значения) → `.env.<mode>.local` → `.env.<mode>` → `.env.local` → `.env`. Поддерживаются подстановки `${VAR}`; отсутствующие файлы пропускаются. Mode `local` зарезервирован. В браузер автоматически передаются только переменные `PUBLIC_*` через `import.meta.env.PUBLIC_*` и `process.env.PUBLIC_*`; их значения фиксируются при сборке. Глобальные help/version env не читают. Bin отключает автоматическую загрузку env самим Bun. При прямом запуске JS используйте `bun --no-env-file packages/cli/bin/chef.js ...`; обычный `bun bin.js` предварительно загрузит env и изменит приоритеты.

Плагин [`@micro-chef/plugin-env-types`](website/src/content/docs/guides/environment.md#типы-переменных-окружения)
при запуске dev/build/types подключает типы изображений в `src/env.d.ts`,
сохраняя ручные объявления. При наличии `.env.example` он также генерирует
и подключает `src/variables.d.ts`. Без плагина для импортов PNG, SVG и других
изображений достаточно `/// <reference types="@micro-chef/cli/client" />`.

## Микрофронты в dev

Для зависимостей со стенда задайте общий `federation.devOrigin`:

```ts
federation: {
  devOrigin: "https://apps.example.com",
  remotes: [
    "@admin/catalog",
    { name: "@admin/reports", entry: "/custom/reports/mf-manifest.json" },
    { name: "@admin/profile", entry: "http://localhost:3002/mf-manifest.json" },
  ],
}
```

Строковое имя и entry от `/` используют общий origin; абсолютный entry имеет
приоритет и не требует devOrigin. `chef dev` направляет browser entry на
локальный прокси для каждого объявленного remote. Manifest, remoteEntry,
JS/CSS и динамические чанки при стандартном `assetPrefix: "auto"` загружаются
с origin host, поэтому remote не нужен CORS для этих запросов. Origin без пути;
query в entry сохраняется.
Без devOrigin относительный entry в dev вызывает ошибку настройки.

Manifest передаётся без проверки и изменения `publicPath`/`getPublicPath`.
Явные адреса ресурсов сохраняются и могут вести напрямую на другой origin.
Redirect отклоняется — укажите конечный URL. Для приложений с exposes
Chef отключает lazy compilation в dev, чтобы динамические чанки не пытались
запустить компиляцию на сервере host. Повторное включение этой настройки
в `rsbuild.configure` требует собственной маршрутизации lazy compilation.
Прикладные WebSocket подключённого remote проксируются. Сквозной remote HMR
не гарантируется; изменения remote проверяются
перезагрузкой host. Host HMR сохраняется.

В dev для скачивания типов используется `typesOrigin ?? devOrigin`; абсолютный
entry сохраняет приоритет. Build и `chef types` используют typesOrigin.
Обычный build сохраняет исходные browser entry. В dev объявление remote включает
и proxy его сервера: `/admin-widgets/api/...` направляется на devOrigin вместе
с телом запроса, Cookie и Authorization. Работает и `appUrl` внутри remote.
Для отключения credentials у отдельного remote задайте
`serverProxy: { credentials: false }`. Произвольные необъявленные приложения
не проксируются. [Контракт публичных путей](docs/DEPLOYMENT.md#прокси-remotes).

Чтобы сохранить эти прокси в сборке:

```sh
chef build --proxy-remotes
chef preview
# Или запустить самостоятельный сервер сборки:
bun dist/server/index.js
```

Флаг использует те же `federation.devOrigin` и абсолютные entry, что и dev.
Маршруты и upstream-адреса фиксируются при build; preview и standalone берут
их из артефакта. Служебные пути прокси находятся под `basePath` приложения.
Preview также проксирует [весь публичный путь каждого remote](docs/SERVER.md#прокси-ресурсов-микрофронтов-в-сборке)
по HTTP и WebSocket, например `/admin-widgets/*`. Как и в dev, Cookie и Authorization
передаются по умолчанию. Отключить их можно через `serverProxy: { credentials: false }` у remote.
Без флага прокси не создаются. При раздаче только статики нужен внешний
сервер с этими маршрутами.

В `build --proxy-remotes` для вызовов API remote через `appUrl` включите `serverProxy: {}`.
В preview этот маршрут передаёт credentials по умолчанию. В standalone
для передачи credentials укажите `serverProxy: { credentials: true }`.
`@micro-chef/runtime` запрещён в `shared`; при CDN задайте `server.publicUrl`.
Подробности и миграция — [DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Типы микрофронтов

`chef dev` и `chef build` получают декларации remotes в `@mf-types`. Если проект экспортирует `exposes` и содержит `tsconfig.json`, MF генерирует `@mf-types.zip` и `@mf-types.d.ts`, публикует их вместе с assets и указывает в manifest. Для генерации установите TypeScript в проекте. Архивы типов нужно размещать вместе со сборкой remote.

Для entry от корня сайта задайте origin, доступный CLI (в dev без typesOrigin используется devOrigin):

```ts
federation: {
  typesOrigin: "https://apps.example.com",
  remotes: ["@admin/catalog"],
}
```

CLI скачает manifest с `https://apps.example.com/admin-catalog/mf-manifest.json`. Браузерный entry останется `/admin-catalog/mf-manifest.json`. Абсолютным entry `typesOrigin` не нужен. Origin не должен содержать путь, query, fragment или учётные данные.

Подключите скачанные декларации в своём `tsconfig.json` (сохраните остальные paths):

```json
{
  "compilerOptions": {
    "paths": { "*": ["./@mf-types/*"] }
  }
}
```

Добавьте `@mf-types/` в `.gitignore`. CLI не редактирует tsconfig. Для прямого импорта `@admin/catalog/Widget` используются декларации из архива; типизация динамического `loadRemote` отдельно не добавляется.

В `.env`, `.env.<mode>` или окружении процесса задайте `CHEF_TYPES_DISABLED=true` (также поддерживается `1`), чтобы отключить автоматическую генерацию **и скачивание** типов. Значения `false`, `0` и пустая строка не отключают. Флаг не публикуется в браузер.

`chef types` запускает подключённые генераторы в порядке `env`, `openapi`, `css`, `mf`.
Например, `chef types --exclude openapi,mf` обновит локальные декларации
без обращения к схемам и remotes. Для env и OpenAPI нужны соответствующие плагины.
Этап OpenAPI обновляет также клиенты и моки. При `federation: false`
пропускается только MF. Команда не собирает приложение и не запускает `tsc --noEmit`.
[Этапы и ограничения](website/src/content/docs/reference/cli.md#types).

Этап `mf` получает типы remotes и генерирует свои exposes даже при `CHEF_TYPES_DISABLED=true`. Архивы exposes записываются в `output.dir` без очистки каталога. Preview и help типов не создают.

Ошибка получения remote-типов в dev/build — предупреждение; `chef types` завершается с ошибкой. Генерация exposes требует корректного TypeScript-проекта. Типы потребителя обновляются при запуске dev/build либо вручную через `chef types`; постоянная синхронизация изменений remote не включена.

## Удалённые env

Необязательный `chef.env.ts` в root проекта экспортирует async-загрузчик. CLI вызывает его после локальных env, до импорта `chef.config.ts`. Результат перекрывает и `.env`, и окружение процесса; в браузер автоматически передаются только `PUBLIC_*`.

```ts
// chef.env.ts
import type { EnvLoader } from "@micro-chef/cli";

const loadEnv: EnvLoader = async ({ mode, signal }) => {
  const serviceUrl = process.env.ENV_SERVICE_URL;

  if (!serviceUrl) {
    throw new Error("Не задан ENV_SERVICE_URL");
  }

  const url = new URL(serviceUrl);
  url.searchParams.set("mode", mode);

  const response = await fetch(url, { signal });

  if (!response.ok) {
    throw new Error("Не удалось получить окружение");
  }

  return response.json();
};

export default loadEnv;
```

Контекст также содержит `command` и `root`. Загрузчик можно импортировать из своего пакета. CLI проверяет `Record<string, string>` до применения; строки возвращаются буквально, пустое значение перекрывает предыдущее. Ошибка останавливает запуск. Глобальные help/version загрузчик не вызывают; проектная справка вызывает. Загрузчик и его результаты не включаются в standalone-сервер: его runtime env передаётся при запуске. [Подробности](docs/SERVER.md#удалённые-env).

## Плагины

```ts
import { definePlugin } from "@micro-chef/cli";

export const diagnostics = () =>
  definePlugin({
    id: "acme:diagnostics",
    apiVersion: 1,
    setup(api) {
      api.commands.register({
        name: "diagnostics",
        description: "Проверить проект",
        options: { verbose: { type: "boolean", default: false } },
        load: () => import("./diagnostics-command"),
      });
    },
  });
```

Handler экспортирует `async run(ctx, options)`. В `ctx` доступны `root`, `command`, `mode`, `app`, readonly `config`, `logger`, `signal`, `onDispose`. Регистрируйте cleanup сразу после создания ресурса. Для типизации полной конфигурации используйте `CommandContext<ResolvedChefConfig>`; обычные команды могут обходиться общим `ctx.app`.

`requires` задаёт обязательные зависимости; `before`/`after` — порядок между присутствующими плагинами. Дубликаты id/команд/aliases и циклы запрещены. Setup синхронный и только регистрирует возможности. Hooks: `beforeCommand`, `afterCommand`, `onCommandError`. Регистрация закрывается после setup.

Chef-плагин расширяет CLI и lifecycle. Rsbuild-плагин расширяет сборку. Для второго используйте `rsbuild.configure` или `api.extensions.contribute(rsbuildConfigPoint, ...)` из `@micro-chef/plugin-rsbuild`. Полный пример отдельной команды — [examples/command-plugin](examples/command-plugin/plugin.ts).

Tailwind CSS 3 подключается отдельным `@micro-chef/plugin-tailwind`:
`plugins: [createTailwindPlugin()]`. Плагин содержит PostCSS и активируется
при наличии `tailwind.config.*` в корне приложения.
[Подключение и пример](website/src/content/docs/guides/react-styles.md#tailwind-css-3).

Плагин [Storybook](website/src/content/docs/plugins/storybook.md) добавляет
`chef storybook` и `chef storybook-build`. Локальные истории используют
Rsbuild и прокси Elysia. Для импорта remotes включите
`createStorybookPlugin({ federation: true })`.

## Пресеты

Пресет — объект `ChefPreset` с настройками, `plugins` и `configTransformers`. Он может заполнить конфиг приложения и подключить общие расширения:

```ts
import {
  createDefaultPreset,
  defineConfig,
  definePreset,
} from "@micro-chef/cli";

const company = definePreset({
  extends: createDefaultPreset(),
  app: { scope: "admin" },
  server: { port: 4000 },
});

export default defineConfig({
  preset: company,
  app: { name: "catalog" },
});
```

Явный `preset` заменяет неявный стандартный; для его дополнения задайте `extends: createDefaultPreset()`. У пресета один родитель, цепочка применяется от дальнего предка к потомку, затем настройки проекта. Известные секции объединяются на один уровень, массивы и словари настроек заменяются целиком, `plugins` и `configTransformers` дописываются. Циклы наследования и дубликаты plugin id запрещены; deep merge и замены плагинов по id нет. [Правила и пример трансформера](docs/CONFIGURATION.md).

Сервер выбирается зарегистрированным провайдером, отдельного поля `serverPlugin` нет. Удалённый ключ отклоняется. `server` задаёт настройки, а не реализацию сервера. [Контракт серверного плагина](docs/SERVER.md#серверный-chef-плагин).

## Расширенная настройка

`configTransformers` — последовательность sync/async функций, преобразующих
объединённый конфиг перед любым plugin setup. Контекст содержит `root`,
`configFile`, `command`, `mode`, `signal` и `logger`. Они выполняются один раз
для любой проектной команды, включая справку. Глобальные help/version проект
не загружают. Явные CLI overrides имеют последний приоритет.

Это позволяет хранить `https://{{API_HOST}}/api/v1` в исходном конфиге,
а получение значений и подстановку реализовать своим трансформером. Готовые backend
URL фиксируются в серверной сборке. [Контракт и пример](docs/CONFIGURATION.md).

Для подмены адресов по `attributes.name` добавьте `overrideUrls` из
[`@micro-chef/transformer-override-url`](website/src/content/docs/reference/transformers.md#подмена-адресов-из-окружения)
в `configTransformers`. Например, `CHEF_OVERRIDE_URL_CATALOG_API` задаёт
адрес для `catalog-api`. Без значения сохраняется адрес из конфига.

```ts
rsbuild: {
  configure(config) {
    config.server = {
      ...config.server,
      cors: { origin: ['http://127.0.0.1:3000'] },
    };
  },
}
```

Без явного allowlist cross-origin доступ не разрешён. Callback может изменять draft либо вернуть новый RsbuildConfig, в том числе асинхронно. Root, mode, strictPort, явные CLI overrides и управляемый MF-плагин защищены проверками. Native hooks проверяются после нормализации и в конце onBeforeCreateCompiler, до открытия портов/сборки. Это защита от ошибок конфигурации, не sandbox доверенного кода.

## React

Поддержка React встроена в Micro Chef: CLI сам подключает `@rsbuild/plugin-react`, JSX/TSX и локальный Fast Refresh. Устанавливать или регистрировать этот плагин в проекте не нужно. Приложение объявляет свои runtime-зависимости `react` и `react-dom`; для TypeScript — `@types/react` и `@types/react-dom`. Проверенный набор: React/React DOM 19.3.1, встроенный React-плагин 2.1.1 с Rsbuild 2.3.6.

Для диагностики рендеров задайте `CHEF_REACT_SCAN=1` в `.env.development`
и запустите `chef dev`. React Scan поставляется с backend и загружается до
React. Без флага, в `dev --mode production`, при build и preview он не
подключается. [Подробности и CSP](docs/CONFIGURATION.md#react-scan).

Минимальный конфиг React-приложения без federation:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "admin", name: "catalog", entry: "./src/index.tsx" },
  federation: false,
});
```

Для TypeScript задайте `jsx: "react-jsx"` в tsconfig.json. При использовании federation оставьте в `src/index.ts` вызов `import("./bootstrap")`, а JSX и `createRoot` разместите в `src/bootstrap.tsx`: асинхронный вход позволяет MF подготовить shared зависимости. `federation.shared` остаётся явным контрактом host/remote: в примерах `react` и `react-dom` объявлены singleton с `requiredVersion: "^19.3.1"`.

[Примеры host/remote](examples/README.md) показывают remote React-компонент с hooks, lazy-загрузку и локальный Fast Refresh без ручной настройки React-плагина. SSR не добавлен.

## Сервер

По адресу `<basePath>/__chef/meta.json` доступны [метаданные микрофронтенда](website/src/content/docs/guides/build-preview.md#метаданные-микрофронтенда) с именем, версией, хешем коммита, ближайшим Git-тегом, режимом и целью сборки.

Стандартный пресет подключает Chef-плагин Elysia; другой сервер определяется составом `plugins` в пресетах и проекте. Пользовательские обработчики Elysia задаются в необязательном `chef.server.ts` через `defineServer` из `@micro-chef/cli/server`; данные для них — в `server.options` основного конфига. `chef dev` обслуживает фронт с HMR; `chef build` выпускает frontend и `dist/server/index.js`; `chef preview` запускает готовый результат. Production: `bun --no-env-file dist/server/index.js`. [Конфигурация и поставка сервера](docs/SERVER.md).

## Архитектура и ограничения

| Пакет                                  | Ответственность                                                      |
| -------------------------------------- | -------------------------------------------------------------------- |
| `@micro-chef/core`                     | Контракты, граф плагинов, реестр команд, lifecycle и ресурсы         |
| `@micro-chef/cli`                      | Launcher `chef`, Commander, Zod, `defineConfig` и стандартный пресет |
| `@micro-chef/server`                   | Серверный контракт, выбор провайдера и общий lifecycle ожидания      |
| `@micro-chef/plugin-elysia`            | Chef-плагин Elysia, серверный модуль, dev-мост и production runtime  |
| `@micro-chef/plugin-rsbuild`           | Build/dev/preview, композиция Rsbuild и проверки настроек            |
| `@micro-chef/plugin-module-federation` | MF2 contributor, manifest и защита управляемого плагина              |

Core не импортирует backend или HTTP-контракты. Rsbuild зависит от `@micro-chef/server` и не импортирует Elysia. Elysia регистрирует `ServerProvider` через `setup`; реализация сервера и сборщик загружаются только при выполнении соответствующей команды.

SSR, деплой, оркестрация нескольких проектов, сквозной remote HMR и другие сборщики не входят в MVP. Windows x64 входит в целевые платформы вместе с Linux/macOS; в CI добавлен Windows runner. Фактический Windows-прогон пока не выполнен, поэтому совместимость ещё не подтверждена. CLI выполняется под Bun, не под Node.js. В текущем upstream-графе остаются два peer warning для optional WASM dependencies `@emnapi/core/runtime`; native macOS arm64 и browser smoke проверены.

- [AGENTS.md](AGENTS.md) — контекст и правила работы.
- [Рефакторинг](docs/REFACTOR.md) — актуальная структура и инструменты.
- [Архитектура](docs/superpowers/specs/2026-12-01-micro-chef-design.md) — принятые решения.
- [План](docs/superpowers/plans/2026-12-01-micro-chef-mvp.md) — этапы и проверки.
- [STATUS.md](docs/STATUS.md) — фактический прогресс и ограничения.
