# Состояние Micro Arch

Обновлено: 2026-12-01. Рабочая ветка: `feat/mvp`, базовая — `master`.

## Реализовано

MVP: конфигурация объектом или async factory, plugin graph, регистрация команд и aliases, lifecycle hooks, cleanup, lazy backend, build/dev/preview на Rsbuild, Module Federation 2 с manifest. Есть host/remote примеры, сторонняя команда, CI и установка tarballs в отдельный проект.

После исходного MVP выполнен рефакторинг по запросу пользователя:

- Четыре пакета: `@micro-arch/core`, `@micro-arch/cli`, `@micro-arch/plugin-rsbuild`, `@micro-arch/plugin-module-federation`. Facade объединён с CLI; executable по-прежнему `arch`.
- Zod проверяет конфигурацию и вложенные параметры shared. Сообщения содержат пути ошибок, без дампа значений.
- Commander разбирает globals/options и создаёт справку. Arch сохраняет собственные контракты команд, точные имена options, запрет повторов и ленивую загрузку handlers.
- Core разделён на контракты, граф плагинов, реестр, проверку команд, lifecycle и стек ресурсов. Rsbuild отдельно отображает настройки, применяет contributors/configure и управляет backend.
- Bun fmt заменил Prettier; Biome используется только для lint. Turborepo заменил ручной скрипт сборки графом задач.
- Launcher существует до первой сборки: pnpm определяет Bun при создании bin shim даже без dist.
- Форматирование применяется ко всему репозиторию; длинные строковые fixtures раскрыты в читаемый многострочный код.

## Фактические проверки

Локальная платформа: macOS arm64. Bun 1.4.5, pnpm 12.25.1, TypeScript 7.0.2, Rsbuild 2.3.6, MF Rsbuild plugin 2.9.4, Commander 15.1.0, Zod 4.6.7, Turbo 2.11.13, Biome 2.6.9, Consola 3.4.2.

- `pnpm install --frozen-lockfile` проходит.
- `pnpm check` проходит: Bun format check, Biome lint, сборка, typecheck, unit/integration, Chromium и package smoke.
- 50 unit/compatibility/integration tests на macOS: CLI, config, plugins, lifecycle, env, CORS, native hooks, build/server, SIGINT/SIGTERM, shutdown timeout, symlink safety, typed handlers и plugin options.
- 2 Chromium tests: host получает remote через manifest/chunks в dev и production preview.
- Четыре tarballs устанавливаются вне workspace; проверены установленный executable, build, custom env mode и declarations/type inference.
- Проверены сборка после удаления dist, повторная сборка из кеша Turbo и команда diagnostics через workspace bin.
- Независимое ревью выявило и помогло исправить обработку options с префиксом `no-` и фильтрацию `PUBLIC_*` в Turbo. Регрессии parser покрыты тестами; разрешённая переменная подтверждена через Turbo dry run.

## Инварианты и инструменты

- Core не импортирует Commander, Zod, Rsbuild или MF. Публичный config принадлежит CLI, backend-типы — плагинам.
- Bin использует `bun --no-env-file`; прямой запуск JS тоже требует этого флага.
- Базовый CORS — `{ origin: [] }`; remote явно разрешает origin host.
- Output проверяется по canonical paths, включая symlink и native overrides. Запрещены внешние каталоги, root и каталог, содержащий source entry.
- Native config проверяется после initConfigs и в post onBeforeCreateCompiler. Federation регистрирует обязательный plugin/native validator через `protectPlugin`; Rsbuild не импортирует MF.
- Публичные configure/contributor contexts не раскрывают registry. Resolved config не замораживает plugin instances.
- Cleanup выполняется один раз в обратном порядке; исходная ошибка не теряется при ошибках cleanup.
- Turbo кеширует сборку библиотек, typecheck и unit tests. Integration/browser/package smoke и app dev/build не кешируются. Для app dev/build разрешён passthrough `PUBLIC_*`; дополнительные shell-переменные нужно явно добавить в turbo.json, если они нужны конфигурации.
- Bun 1.4.5 предоставляет `bun fmt`. У проверенного бинарника нет `bun lint`, поэтому используется Biome с отключённым форматтером.
- Release-age pnpm — 1440 минут, с точечными исключениями закреплённых версий начального графа.

## Ограничения

- Windows x64 добавлена как обязательная целевая платформа. CI настроен для Ubuntu/macOS/Windows 2025, но Windows-прогон пока не выполнен. Локально проверена только macOS arm64; CLI под Node.js не поддерживается. На Windows два POSIX-only signal tests пропускаются, остальные проверки остаются включёнными.
- В upstream остаются два peer warning optional WASM graph для `@emnapi/core/runtime`; native macOS arm64 работает, WASM fallback не проверялся.
- Пакеты не опубликованы; доступность npm scope не проверена. Remote origin настроен; изменения этой работы не отправлялись.
- SSR, деплой, multi-project orchestration, сквозной remote HMR и federation type generation не входят в MVP.

## Контекст следующей сессии

Начинать с README, AGENTS и [REFACTOR.md](REFACTOR.md). Исходные spec/plan и IMPLEMENTATION.md — история MVP; при расхождении пакетных имён и инструментов актуален REFACTOR.md. Не повторять первоначальное проектирование и не публиковать пакеты автоматически.

## Подготовка Windows

Добавлены Windows CI, LF через .gitattributes, native temp paths в unit tests, .cmd и PowerShell .ps1 consumer smoke, каталог установки с пробелами и junction для проверки output escape. Проверки остановки различают POSIX signals и принудительное завершение на Windows; обработчики SIGINT/SIGTERM отдельно проверяются через события на всех платформах. Реальный Ctrl+C в Windows-консоли ещё не проверен.

При smoke выявлено, что используемый pnpm воспринимает `%20` в file URL как часть имени файла. Tarball dependencies используют file: пути с нормализованными разделителями без URL-кодирования; установка в каталог с пробелами проверяется явно.

## Единый логгер и закреплённые версии

По запросу пользователя Rsbuild закреплён на 2.3.6, Module Federation Rsbuild plugin/Enhanced — на 2.9.4. Lockfile обновлён, frozen install проходит; в нём больше нет прежних Rsbuild 2.3.7/MF 2.9.5.

Добавлен createArchLogger на Consola с русскими уровнями, областями сообщений, раздельными stdout/stderr и отключением ANSI вне TTY. Русифицированы собственные ошибки, справка Commander и ошибки Zod. Rsbuild подключён через customLogger, infrastructure console Rspack — отдельным адаптером. Свои сводки файлов и URL проходят тот же уровень фильтрации, что нативные логи. Code frames и исходная диагностика не переписываются.

Полный pnpm check прошёл: 50 unit/integration, 2 Chromium tests, типы, форматирование, lint и четыре tarballs. Отдельно проверены ошибка компиляции с сохранением строки исходника, неизвестные CLI options, пустой вывод при logLevel=silent и русские URL предпросмотра. Независимое ревью выявило и помогло исправить переписывание литерала «10s» в code frame и обход logLevel в сводках.

Подробнее: [LOGGING.md](LOGGING.md). Windows остаётся целевой платформой с CI; локально эта работа проверена на macOS.

## Scoped federation

Добавлены обязательные `app.scope`/`app.name`, публичная идентичность `@scope/name` и remotes-массив строк либо `{ name, entry }`. По умолчанию manifest запрашивается с `/scope/name/mf-manifest.json` на текущем origin; явный entry принимает root-relative путь или HTTP(S) URL к `.json`. Дубликаты имён и неверные entry отклоняются. Внутренние MF container names кодируются без коллизий; scoped aliases сохраняются в импортах.

Изначальный default `/scope/name/` заменён по запросу пользователя на корень: `basePath: ""`. Нужный префикс задаётся явно верхнеуровневым `basePath`, без обязательного завершающего слеша. `dev.assetPrefix`/`output.assetPrefix` по умолчанию auto: это сохраняет origin manifest для чанков и работу через общий proxy. Production routing обеспечивает внешний сервер. Сквозной remote HMR/WebSocket через proxy не входит в проверенные гарантии.

Мигрированы examples, fixtures, tarball consumer и документация. Независимое ревью обнаружило принятие manifest URL без .json; добавлена явная валидация и регрессионный тест. Заключительный `pnpm check` прошёл после исправления ревью: формат, lint, сборка, typecheck, 54 unit/compatibility/integration tests, 4 Chromium scenarios и установка/сборка/декларации четырёх tarballs. Browser scenarios проверяют абсолютный remote entry и единый origin с нестандартным путём, включая одинаковое имя в разных scope, в dev и production preview. Локальная платформа — macOS arm64; Windows CI в этой сессии не запускался.

## Elysia: dev и production из общего конфига

Добавлен `@micro-arch/plugin-elysia` (Elysia 1.4.32, ts-morph 28.0.0). `server.configure(app, context)` в arch.config.ts расширяет Elysia синхронно/асинхронно; пользовательский server.ts не требуется. Dev обслуживает запросы и HMR через Elysia с внутренним loopback-мостом к Rsbuild middleware. Build выпускает frontend и `dist/server/index.js`; preview запускает готовый результат без создания Rsbuild. Самостоятельный запуск — `bun --no-env-file dist/server/index.js`.

Серверный bundle сохраняет замыкания и runtime env. AST-проекция отделяет build-only секции и локальные bindings; непрозрачные factories сохраняются целиком. Если после проекции в серверный граф попадает Rsbuild/Rspack, сборка завершается ошибкой. Runtime host/port учитываются до явных overrides. Статика ограничена списком frontend-файлов: серверный код, скрытые и добавленные после сборки файлы не раздаются. Каталог server не может быть symlink/junction.

Финальный `pnpm check` прошёл на macOS arm64: Bun format, Biome lint, сборка пяти пакетов, typecheck, 61 unit/compatibility/integration tests, 5 Chromium scenarios и установка/сборка/декларации пяти tarballs. Отдельно проверены HMR без перезагрузки документа, перенос dist без исходников/node_modules, runtime env/port, async configure и factory с локальными build-only импортами. Независимое ревью выявило и помогло исправить включение сборщика в production, игнорирование runtime-порта и обработку локальных bindings factory; исходные repro подтверждены исправленными.

Позднее добавлены декларативные HTTP-прокси `backends`, см. раздел ниже. Расширенные CORS-политики задаются Elysia-плагинами; автоматически сохраняются статические headers и строковый allowlist Rsbuild. Нативные addons/вычисляемые импорты и дополнительные файлы требуют проверки поставки. HTTPS через внешний proxy; сквозной remote HMR и multi-project orchestration не заявляются. Windows требует CI и остаётся неподтверждённым. Коммит и push этой работы не выполнялись; исходные незакоммиченные изменения сохранены.

Публичный контракт и ограничения: [SERVER.md](SERVER.md).

## React

Frozen install проходит; независимое ревью существенных замечаний не выявило.

React поддерживается стандартным backend Micro Arch автоматически. По уточнению пользователя @rsbuild/plugin-react 2.1.1 перенесён внутрь @micro-arch/plugin-rsbuild как runtime dependency и лениво подключается при build/dev. Ручная регистрация и прямая dependency плагина удалены из host/remote. Core не менялся; help/version и сторонние команды сохраняют ленивую загрузку backend. React/React DOM 19.3.1 остаются runtime-зависимостями приложения; federation.shared задаётся явно.

Host/remote используют async bootstrap и TSX. Host через lazy/Suspense рендерит exposed Counter с useState; remote работает отдельно. Декларация remote написана вручную; генерация federation-типов не включалась. Примеры входят в workspace typecheck.

Проверено на macOS arm64: unit-тест встроенного React сначала падал, после изменения проходит. Полный pnpm check прошёл: формат, lint, сборка пяти пакетов, typecheck, 62 unit/compatibility/integration tests, 6 Chromium scenarios и пять tarballs. React dev/build/preview и локальный Fast Refresh через Elysia проходят без пользовательского pluginReact. Состояние при Fast Refresh сохраняется. Package smoke собирает TSX consumer с react/react-dom и без прямой зависимости от @rsbuild/plugin-react. Старый тест защиты MF обновлён: плагин определяется по имени, а не позиции в массиве.

Сквозной remote HMR, SSR и Windows-прогон не заявляются. Инструкция — README и examples/README.md. Коммит и push этой корректировки не выполнялись.

## Корневой basePath и HTML assets

По запросу пользователя приложение по умолчанию размещается в корне: верхнеуровневый basePath имеет значение "". Префикс задаётся явно, например basePath: "/nvbo/layout", и не выводится из app.scope/name. Входной trailing slash нормализуется; URL точного mount и вложенные SPA-маршруты доступны без принудительного редиректа со слешем. Примеры host/remote используют корень разных origin. Соглашение remotes по имени /scope/name/mf-manifest.json сохранено: для него remote явно задаёт basePath; для remote в корне указывается полный entry.

Причина исходных JS 404: auto assetPrefix оставлял в HTML относительные пути, которые браузер вычислял от URL страницы. CLI задаёт отдельный HTML publicPath от итогового server.base, сохраняя auto для runtime чанков и origin federation. Явные CDN assetPrefix и пользовательский HTML publicPath сохраняются. Production static проверяет границу префикса, обслуживает mount без slash и SPA-навигацию с вложенным trailing slash.

Проверено на macOS arm64: регрессионные config/root browser tests падали до исправления. Новый browser набор проверяет root и /nvbo/layout в dev/preview, отсутствие изменения URL, JS/CSS/dynamic import, соседний префикс и production 404 для missing JS. Существующие cross-origin и same-origin federation и React Fast Refresh проходят. Дополнительная интеграция проверяет native server.base, CDN и HTML override реальной сборкой. Windows CI не запускался. Сквозной remote HMR не заявляется.

Заключительный pnpm check прошёл: 18/18 задач, 64 unit/compatibility/integration tests, 10 Chromium scenarios, format/lint/typecheck, сборка и проверка пяти tarballs. Коммит и push этой работы не выполнялись.

## Backend-прокси

Добавлено верхнеуровневое `backends: [{ from, to }]` с общей реализацией HTTP-прокси в Elysia для dev, preview и самостоятельного production. Префикс from заменяется путём из to, query сохраняется, выбирается самый длинный префикс по границе сегмента. Пути независимы от basePath, пользовательские маршруты имеют приоритет. CLI строго валидирует и нормализует конфиг, standalone повторно проверяет runtime backends. Тип BackendProxy экспортируется CLI и серверным пакетом; Core не менялся.

Передаются сырые тела запросов и ответов, включая сжатые данные, cookies и статусы. Hop-by-hop headers удаляются, redirect не выполняется и не переписывается. Недоступный upstream даёт 502, таймаут — 504 до начала ответа. WebSocket backend не входит в контракт (501); HMR сохраняется отдельно. Подробнее: [SERVER.md](SERVER.md#backend-прокси).

Проверено на macOS arm64: failing config/proxy tests до реализации; реальные dev/preview и перенесённый standalone без исходников с runtime URL из env; приоритет API, boundary paths, raw POST, cookies, redirect, 404, gzip и недоступный upstream. Независимое ревью выявило лишний slash при точном префиксе и потерю Content-Encoding неизвестного кодирования. Оба исправлены с воспроизведёнными RED→GREEN тестами; прокси сохраняет исходные representation bytes и headers через Bun fetch decompress:false.

Заключительный pnpm check после исправлений прошёл: 18/18 задач, 72 unit/compatibility/integration tests, 10 Chromium scenarios, format/lint/typecheck, сборка и проверка пяти tarballs. Windows CI не запускался. Коммит и push не выполнялись.
