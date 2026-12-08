# История состояния Micro Chef

Исторические записи до исправлений контрактов сборки 2026-12-08. Описания
старых API и результаты проверок относятся к соответствующим этапам.
Актуальное состояние — в [STATUS.md](STATUS.md).

## Аудит кода, архитектуры и безопасности — 2026-12-08

Проверена ревизия `468e941`; исходное рабочее дерево чистое. Исправления
исходников и зависимостей не выполнялись. Конфигурация и плагины считаются
доверенным кодом: ошибки защиты файлов ниже — риск потери данных при
настройке сборки, а не удалённое исполнение кода.

Подтверждённые проблемы, в порядке исправления:

- **P1 — dev Host/Origin gate не охватывает внешний сервер.**
  `packages/plugin-elysia/src/dev.ts:143,202–213`: backend, пользовательские
  маршруты и HMR обрабатываются до frontend middleware Rsbuild. Локальный
  HTTP/WS-тест с посторонними Host/Origin дал frontend 403, backend/user 200
  и успешное HMR-соединение. Нужна общая проверка Host до маршрутизации и
  Origin при WebSocket upgrade. Полная браузерная DNS-rebinding атака не
  воспроизводилась; подтверждён обход серверной проверки. Проблема из
  аудита 2026-12-03 сохраняется.
- **P1 — сборка может очищать служебные каталоги.**
  `packages/plugin-rsbuild/src/output.ts:55–91` проверяет вложенность и
  единственный entry, но разрешает `.git`. В одноразовом fixture сборка
  завершилась успешно и удалила контрольный `.git/HEAD`. Нужны запреты на
  служебные каталоги и проверка пересечений с входными файлами до очистки.
  Проблема из аудита 2026-12-03 сохраняется.
- **P1 — проверка output не ограничивает пути отдельных assets.**
  `packages/plugin-rsbuild/src/backend.ts:207–237` проверяет `distPath.root`
  и `output.path`, но не конечные имена файлов. Изолированная сборка с
  вложенным путём JS за пределы output успешно перезаписала контрольный
  файл рядом с dist. Нужна проверка всех emitted paths до записи, включая
  filename/chunkFilename и результаты нативных плагинов.
- **P2 — успешная сборка может выпускать недоступные клиентские JS.**
  `packages/plugin-elysia/src/build.ts:70–74` исключает весь `server/`,
  но Rsbuild разрешает `distPath.js = "server"`. Build завершился успешно,
  HTML сослался на JS из этого каталога, preview ответил 404. Нужно заранее
  согласовать зарезервированные пути server provider и frontend builder,
  отклоняя конфликт до записи. Проблема из аудита 2026-12-03 сохраняется.
- **P2 — предварительная валидация мешает CLI override.**
  `packages/cli/src/application/run.ts:163–176` сначала разрешает конфиг
  без overrides. При некорректном исходном `output.dir` корректный
  `--out-dir dist` не применяется: CLI завершается с кодом 2. Требуется
  разделить проверку структуры/регистрацию команд и разрешение итоговых
  значений с CLI overrides; файловые ограничения проверять для результата.

### Зависимости

`pnpm audit --json` сообщил **1 High**, 0 Critical: транзитивный `ws@8.21.3`
через `@module-federation/dts-plugin@2.9.4`.
[GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)
описывает исчерпание памяти автоматическими Pong; исправленная ветка 8.x
начинается с 8.23.0. Установленный DTS broker использует WebSocket.Server.
Наличие уязвимой зависимости подтверждено; достижимость атаки в конкретном
развёртывании не проверялась, нагрузочное воспроизведение не выполнялось.
Следующий шаг — обновление транзитивного ws с проверкой DTS/HMR при сохранении
закреплённого MF 2.9.4. Lockfile не менялся.

### Лишний код и границы

В `packages/plugin-rsbuild/src/backend.ts:136–141` осталась ветка preview,
хотя штатный preview идёт прямо в ServerProvider и не вызывает createBackend.
Это небольшой кандидат на удаление, не функциональный дефект.
В отслеживаемых файлах не обнаружены node_modules/dist, лишние lockfiles или
логи. Проверенные границы Core, ServerProvider и ленивых command handlers
сохранены. Крупный архитектурный передел по результатам аудита не требуется;
приоритет — единые проверки сетевого входа и файлового вывода.

### Проверки и ограничения

`TURBO_FORCE=true pnpm check`: **28/28 задач без кеша**, format/lint/build/
typecheck, **314 unit**, **132 integration/compatibility**, **39 Chromium**,
установка и проверка **8 tarballs**. Bun 1.4.5, macOS arm64, TMPDIR
`/private/tmp`; тестовые серверы запускались вне sandbox. Windows/Linux CI
не запускался. Сохраняются lint info и предупреждение tsdown о TypeScript 7.0.

Дополнительные проверки static traversal/symlink, изоляции credentials,
redirect policy, архивных путей create и удаления GL_TOKEN из install env
не выявили новых подтверждённых проблем. OpenAPI-тесты отклонили file://
и ссылки на другой host/port, сохранили generated paths внутри output и
подтвердили экранирование комментариев. Context7 не нашёл релевантную
документацию Kubb; эти свойства проверялись по установленному коду и runtime.
Один итоговый ответ вспомогательного ревьюера был заблокирован платформой;
результат не считается отдельным завершённым независимым ревью.

## Независимые адреса dev и production — 2026-12-08

Добавлены `dev.host/port` для `chef dev`. `server.host/port` остаются адресом
production-сборки и её preview/standalone. Обе секции независимо получают
`localhost:3000`; выбор зависит от команды, а не mode. Dev CLI overrides
меняют только dev-секцию. Пресеты сливают её по полям, трансформеры видят
обе секции. Общие server options, headers, modules и publicUrl сохранены.
Core и ServerProvider не изменены, новых зависимостей нет.

Миграция до публикации: нестандартный адрес разработки теперь нужно явно
указывать в `dev`; `server` больше не служит fallback. Примеры, тестовые
конфиги и документация обновлены. [Контракт](CONFIGURATION.md#адреса-dev-и-production).

Новые unit/integration-проверки сначала воспроизвели отсутствие dev-секции
и неверный выбор адреса. Проверены независимые defaults, CLI flags, пресеты,
трансформеры, валидация, custom mode и HMR/CSP; одновременные dev/preview,
снимок production-адреса после изменения конфига, standalone и занятый порт.
Выполнены typescript-craftsmanship, отдельный code-simplifier и финальное
ревью diff. Независимое ревью не выявило существенных замечаний; уточнена
принадлежность dev.assetPrefix/dev.client нативному конфигу Rsbuild.

Финальный `pnpm check`: **28/28 задач (21 из кеша)**, format/lint/build/typecheck,
**314 unit**, **132 integration/compatibility**, **39 Chromium-сценариев**,
установка и проверка **8 tarballs**. Локально macOS arm64, Bun 1.4.5,
TMPDIR `/private/tmp`. Windows/Linux CI не запускался. Сохраняются прежние
lint info и предупреждение tsdown о TypeScript 7.0. Изменения не опубликованы.

## React Scan только в dev по флагу — 2026-12-08

Rsbuild backend поставляет `react-scan@0.5.7` и подключает его только при
`chef dev`, итоговом режиме сборщика development и `CHEF_REACT_SCAN=1`.
Локальный скрипт загружается до React через HTML head, путь учитывает basePath.
Переменная поддерживается через обычную загрузку env и передаётся корневым
Turborepo dev. Build/preview игнорируют её, включая build с development mode;
клиентский env не содержит флаг. Core и ChefConfig не расширены.

Проверены включение из `.env.development`, фактические события рендера и панель
в Chromium, отключение без флага, отсутствие скрипта и кода Scan в build и
preview даже с флагом. Unit-матрица покрывает custom mode, production dev
и выключающие значения. CSP не расширяется: запрещённый worker использует
fallback на основной поток. React Scan также пытается проверить версию
React Grab во внешнем сервисе; стандартная CSP блокирует запрос, возможны
сообщения CSP в браузере. [Контракт и ограничения](CONFIGURATION.md#react-scan).

Выполнены typescript-craftsmanship, отдельный проход code-simplifier и финальное
ревью diff: использованы штатные Rsbuild copy/HTML tags без новых абстракций.
`pnpm check`: **28/28 задач (5 из кеша)**, format/lint/build/typecheck,
unit, **130 integration/compatibility**, **39 Chromium-сценариев**, **8 tarballs**.
После усиления проверки событий рендера отдельно повторены все три новых
Chromium-сценария — успешно. Локально macOS arm64, Bun 1.4.5, TMPDIR
`/private/tmp`; Windows CI не запускался. Сохраняются прежние lint info
и предупреждение tsdown о TypeScript 7.0. Изменения не опубликованы.

## Встроенные Sass и типы CSS Modules — 2026-12-08

Стандартный Rsbuild backend лениво подключает `@rsbuild/plugin-sass@2.1.0`
и `@rsbuild/plugin-typed-css-modules@1.3.1` вместе с React. Плагины поставляются
как runtime-зависимости backend, со стандартными настройками. Приложению
не нужны дополнительные зависимости или регистрация плагинов. Dev/build
компилируют `.scss`/`.sass` и создают `.d.ts` рядом с импортированными
CSS Modules, включая Sass/SCSS. Версии Rsbuild 2.3.6 и MF 2.9.4 сохранены.

Новый интеграционный тест сначала воспроизвёл отсутствие Sass-поддержки;
после изменения оба сценария dev/build проходят. Проверяются CSS-результат
и декларации для `.module.css`, `.module.scss`, `.module.sass`. Smoke из
tarballs дополнен сборкой Sass Module и проверкой декларации без установки
плагинов в consumer. Выполнены typescript-craftsmanship, отдельный проход
code-simplifier и финальное ревью diff; дополнительные абстракции не нужны.

`pnpm check`: **28/28 задач (18 из кеша)**, format/lint/build/typecheck,
**130 integration/compatibility**, unit и Chromium, проверка **8 tarballs**.
Локально macOS arm64, Bun 1.4.5, TMPDIR `/private/tmp`; Windows CI не запускался.
Сохраняются три прежних lint info и предупреждение tsdown о TypeScript 7.0.
Изменения не опубликованы.

## Серверные модули пресетов — 2026-12-07

Добавлен `server.modules`: список ссылок на серверные модули с
`defineServer({ setup?, routes? })`. Списки конкатенируются от родительского
пресета к дочернему и приложению, локальный `chef.server.ts` добавляется
последним. Трансформеры могут заменить итоговый список. Package specifiers
и относительные пути разрешаются от root приложения; абсолютные пути и
`file:` URL позволяют пресету ссылаться на собственные файлы. Повтор одного
реального файла отклоняется, включая symlink.

Все setup выполняются на общем корне перед routes; локальные route-hooks
изолированы по модулям. Dev загружает модули при запуске, build включает их
в серверную сборку без исполнения. Preview использует артефакт даже после
изменения исходных модулей; перенесённый standalone проверен без пакета
пресета и основного конфига. Серверный marker отсутствует в клиентских assets;
проектный help не импортирует модули. Core не изменён.
[Контракт и примеры](SERVER.md#серверные-модули-пресетов).

Выполнены typescript-craftsmanship, отдельный code-simplifier и финальный
craftsmanship/diff review; независимое ревью существенных замечаний не выявило.
`pnpm check`: **28/28 задач (22 из кеша)**, format/lint/build/typecheck,
**300 unit**, **128 integration/compatibility**, **36 Chromium-сценариев**,
проверка **8 tarballs**. Локально macOS arm64, Bun 1.4.5; Windows CI не запускался.
Для полного прогона использован канонический TMPDIR `/private/tmp`: `/tmp`
даёт ложное расхождение в существующем OpenAPI-тесте symlink.
Сохраняются прежние три lint info и предупреждение tsdown о TypeScript 7.0.
Изменения не опубликованы.

## Создание проекта из GitLab-шаблонов — 2026-12-07

Добавлена встроенная `chef create <каталог>`: без загрузки конфигурации/env
текущего проекта скачивает архив GitLab с GL_TOKEN, выбирает шаблон, запрашивает
переменные, рендерит HBS и запускает pnpm install. Есть repository/template/ref,
name/scope/set и skip-install. Приоритет адреса: flag → env → отдельная пустая
константа defaults.ts; реальный адрес не добавлен. [Контракт](CREATE.md).

Manifest валидируется Zod; бинарные файлы копируются без изменений. Архивы
ограничены по размеру/числу файлов, ссылки и небезопасные пути запрещены.
Файлы проверяются до записи, существующий каталог не перезаписывается.
Ошибка/отмена установки сохраняет проект. Core не расширен, create
зарезервирована CLI, зависимости генератора загружаются лениво.

Выполнены typescript-craftsmanship и отдельный code-simplifier. Независимое
ревью выявило и регрессионные тесты подтвердили коллизии регистра каталогов,
варианты регистра GL_TOKEN в дочернем окружении и влияние установки на
родительский pnpm workspace. Исправлено: проверяется написание каталогов,
токен исключается без учёта регистра, установка использует --ignore-workspace.
Уточнена справка. Тест SIGTERM во время реальной установки сохраняет проект.
Интерактивный выбор из двух шаблонов и ввод переменных проверены в PTY.

`pnpm check`: **28/28 задач (24 из кеша)**, format/lint/build/typecheck,
**294 unit**, **125 integration/compatibility**, **36 Chromium-сценариев**,
проверка **8 tarballs**, включая create --help. Сохраняются три прежних lint
info и предупреждение tsdown о TS 7.0. В прежнем тесте логов общий секрет
`private` заменён уникальным fixture-token, чтобы путь `/private/tmp` не
вызывал ложный отказ проверки утечки.

Закрытый GitLab и Windows CI не проверялись. Локальный runtime — Bun 1.4.5
(временная установка, так как в PATH он отсутствовал), macOS arm64,
workspace pnpm 12.25.1.

## Runtime-модуль chef.server.ts и удаление заголовков — 2026-12-04

Согласованный контракт реализован: `defineServer({ setup?, routes? })` из
`@micro-chef/cli/server`, тип `ServerModule`. Setup настраивает фактический
корневой Elysia до frontend/backend fallbacks; routes монтируются под basePath.
Локальные route-hooks изолированы одинаково с пустым и непустым basePath;
onRequest и явно global/scoped hooks сохраняют нативную семантику Elysia.
Health остаётся вне пользовательских middleware. Старые filename и configure
отклоняются с диагностикой миграции. Примеры, fixtures и tarball smoke обновлены.

Общие `value` и `backends[].headers` поддерживают null. Удаление наследуется,
переопределяется backend и сохраняется в build snapshot. Удалённые frontend
ETag/Last-Modified исключаются из conditional GET/HEAD и If-Range до обработки
в dev/production. Можно убрать встроенные Cache-Control, nosniff и исходящий
X-Request-ID, сохранив внутреннюю корреляцию логов. Конфликты транспортных
заголовков и управляемого CSP отклоняются явно; CSP проверяется также при build.
Нестандартные политики ресурсов задаются штатными hooks в setup, отдельного
DSL для шрифтов/ассетов нет. [Контракт и примеры](SERVER.md).

Выполнены typescript-craftsmanship, отдельный code-simplifier, независимое ревью
и финальный просмотр diff. Замечания ревью по If-Range, build-конфликту CSP и
невалидным экспортам воспроизведены и исправлены с регрессиями.
`pnpm check`: **28/28 задач (6 из кеша)**, format/lint/build/typecheck,
**282 unit**, **116 integration/compatibility**, **36 Chromium-сценариев**,
проверка **8 tarballs**. macOS arm64 / Bun 1.4.5 / pnpm 12.25.1.
Сохраняются три прежних lint info и предупреждение tsdown о TS 7.0.
Windows CI не запускался. Посторонние изменения сохранены.

## Общие и backend-заголовки — 2026-12-04

Добавлены `server.headers` с обязательными `{ value, inherit }` для каждого
заголовка и строковые `backends[].headers`. Общие заголовки действуют на
ответы сервера; backend наследует только `inherit: true`, переопределяет
значения без учёта регистра и добавляет свои. Выбор зависит от фактически
выполненного обработчика, а не только от URL. Настройки работают на всех
HTTP-статусах в dev, preview и standalone и сохраняются в build snapshot.
Словарь общих заголовков заменяется целиком при композиции пресетов.

Схемы и типы принадлежат server, применение — общему response boundary Elysia;
Core не изменён. Проверяются HTTP-имена, значения и дубликаты без утечки значений.
Сохранены streaming, cookies, WebSocket и управляемые CSP/X-Request-ID.
`Vary` объединяется, no-store не ослабляется; метаданные frontend-представления
остаются согласованными с условными запросами и сжатием. Dev обходит 304 при
общем no-store только для GET/HEAD, сохраняя условия записи POST/PUT.
Контракт и примеры — [SERVER.md](SERVER.md#заголовки-ответов),
[дизайн](superpowers/specs/2026-12-04-response-headers-design.md).

Выполнены code-simplifier, финальный craftsmanship/diff review и независимое
ревью; замечания о no-store, Vary/валидаторах и request ID исправлены и покрыты
регрессиями. `pnpm check`: **28/28 задач (14 из кеша)**, format/lint/build/typecheck,
**271 unit**, **111 integration/compatibility**, **36 Chromium-сценариев**,
проверка **8 tarballs**. macOS arm64 / Bun 1.4.5 / pnpm 12.25.1.
Сохраняются три прежних lint info и предупреждение tsdown о TS 7.0.
Windows CI не запускался. Посторонние изменения сохранены.

## Краткие разделы подключений — 2026-12-04

По последнему уточнению пользователя разделы называются «Бекенды» и
«Фронтенды». Каждый микрофронт показывается одной строкой имя → адрес;
прямые и проксируемые подключения объединены без дублей. Строки ресурсов,
API и публичного пути удалены. Формат backend-подключений и скрытие секретов
сохранены. README, LOGGING и дизайн вывода обновлены.

Выполнены code-simplifier, финальный craftsmanship review, проверка TTY и diff.
`pnpm check`: **28/28 задач (6 из кеша)**, format/lint/build/typecheck,
**252 unit**, **106 integration/compatibility**, **36 Chromium-сценариев**,
проверка **8 tarballs**. macOS arm64 / Bun 1.4.5 / pnpm 12.25.1.
Сохраняются три прежних lint info и предупреждение tsdown о TS 7.0.
Windows CI не запускался. Посторонние изменения сохранены.

## Плоские стартовые сводки — 2026-12-04

По уточнению пользователя сводки больше не используют таблицы, колонки,
декоративные линии и подписи протоколов. Параметры выводятся короткими строками,
backend — путь → upstream, remote — имя → upstream с локальными путями ниже.
Upstream каждого remote показывается один раз. Цвет оставлен для адресов сервера,
backend-путей и имён remotes; подписи приглушены. Полные URL, скрытие секретов,
production JSON, NO_COLOR и logLevel сохранены.

Выполнены code-simplifier, финальный craftsmanship review и проверка diff.
Цветной вывод проверен в TTY через Rsbuild → Logger, NO_COLOR — отдельно.
`pnpm check`: **28/28 задач (24 из кеша)**, format/lint/build/typecheck,
**252 unit**, **106 integration/compatibility**, **36 Chromium-сценариев**,
проверка **8 tarballs**. macOS arm64 / Bun 1.4.5 / pnpm 12.25.1.
Сохраняются три прежних lint info и предупреждение tsdown о TS 7.0.
Windows CI не запускался. Посторонний раздел аудита в STATUS и assets сохранены.

## Оформление стартовых сводок — 2026-12-04

Сводки build/dev/preview/start получили голубые заголовки и пути, зелёные
параметры запуска, приглушённые подписи и тонкие разделители cli-table3.
Убраны Cookie/Authorization, пояснение о приоритетах, пустые секции прокси,
корневой basePath и target вне build. Маршруты и длинные URL сохранены.
Новых зависимостей нет; обновлены README, LOGGING и дизайн вывода команд.

Core и адаптер Rsbuild сохраняют базовые ANSI-цвета; управляющие команды
терминала удаляются. Цветовая политика общая, JSON/pipe/CI/NO_COLOR остаются
без ANSI. Проверен цветной TTY через всю цепочку и отключение через NO_COLOR.
Выполнены code-simplifier, финальный craftsmanship review и проверка diff.

`pnpm check`: **28/28 задач**, format/lint/build/typecheck, **252 unit**,
**106 integration/compatibility**, **36 Chromium-сценариев** и package smoke.
macOS arm64 / Bun 1.4.5 / pnpm 12.25.1. Сохраняются три прежних lint info
и предупреждение tsdown о TS 7.0. Windows CI не запускался.
Посторонние изменения в STATUS и assets сохранены.

## Перехват console общим Logger — 2026-12-04

Реализован [согласованный контракт](superpowers/specs/2026-12-04-console-capture-design.md):
console.log/info/warn/error/debug стороннего кода проходят через существующий
Logger/Consola во время работы CLI и сервера. Аргументы форматируются без потерь
обычных объектов; Error использует прежние поля ECS и stack/cause без дампа
произвольных свойств. Прямые stdout/stderr и остальные методы console не подменяются.

Перехват начинается до пользовательского конфига и заканчивается после cleanup,
включая ошибки. Backend применяет итоговый logLevel; серверный модуль сборки
загружается лениво уже под сохранённым уровнем preview/standalone. Вложенные
области восстанавливаются LIFO. Пользовательский Logger с console не зацикливается
и не вызывается повторно через внешнюю область; исходный sink сохраняется даже
между отдельными копиями Core в CLI и серверном bundle.

Выполнены code-simplifier, финальный craftsmanship/diff review и независимое
ревью. Регрессии CLI, раннего импорта при silent и повторного вызова custom
Logger подтверждены red/green тестами. После исправления замечаний нет.

Финальный `pnpm check`: **28/28 задач (3 из кеша)**, format/lint/build/typecheck,
**250 unit**, **106 integration/compatibility**, **36 Chromium-сценариев**,
установка и проверка **8 tarballs**. macOS arm64 / Bun 1.4.5 / pnpm 12.25.1.
Первый прогон с TMPDIR=/private/tmp поймал прежний ложный запрет слова private
в тесте сводки; итоговый прогон со штатным каталогом полностью прошёл.
Сохраняются три прежних lint info и предупреждение tsdown о TS 7.0.
Windows CI не запускался. Посторонний раздел аудита в STATUS и assets сохранены.

## Runtime-логи: JSON и HTTP access — 2026-12-03

Реализован [контракт](superpowers/specs/2026-12-03-runtime-logging-design.md):
стандартный Consola logger выдаёт NDJSON с полями ECS при NODE_ENV=production,
в остальных окружениях сохраняет читаемый вывод и цвета TTY. Формат един для
CLI/сборки/сервера; help/version остаются текстом. Bun.build сохраняет NODE_ENV
для запуска: один артефакт переключает формат без пересборки.

Dev/preview/standalone логируют метод, pathname без query, статус, request ID
и длительность подготовки ответа; health и WebSocket handshake учитываются.
Errors содержат стандартные свойства Error и цепочку cause, proxy errors —
контекст запроса. Framework validation/parse errors очищаются от входных
значений. Тела и заголовки не дампятся; потоки не буферизуются ради логирования.
Полный logLevel передаётся серверу и сохраняется в артефакте.

Выполнены code-simplifier, финальный craftsmanship review и независимое ревью.
Регрессии подтвердили утечку ValidationError и изменение scope middleware до
исправлений; после исправлений тесты проходят. Сохранены AOT/dynamic Elysia,
авторизация fallback, CSP, streaming, HTTP/WS и отключение логов через silent.
Прямой console стороннего кода и пользовательские native serve.routes/serve.error
не перехватываются; эти границы описаны в LOGGING.md.

Финальный `pnpm check`: **28/28 задач (3 из кеша)**, format/lint/build/typecheck,
**243 unit**, **106 integration/compatibility**, **36 Chromium-сценариев**,
установка и проверка **8 tarballs**. macOS arm64 / Bun 1.4.5 / pnpm 12.25.1.
Сохраняются три прежних lint info и предупреждение tsdown о TS 7.0.
Windows CI не запускался. Посторонний раздел аудита в STATUS и assets/ сохранены.

## Health checks и завершение запросов — 2026-12-03

Реализован [утверждённый контракт](superpowers/specs/2026-12-03-health-checks-design.md):
`/health`, `/health/liveness`, `/health/startup`, `/health/readiness` доступны
в корне dev/preview/standalone независимо от basePath и внешних префиксов.
GET/HEAD возвращают 200/503, компактный JSON и no-store; остальные поддерживаемые
Bun методы — 405. Проверки обходят пользовательскую авторизацию, handlers,
proxy и SPA fallback, сохраняют CSP и не опрашивают backend/remotes.

Readiness связана с запуском и остановкой; dev ждёт afterListen Rsbuild.
Начатые HTTP-запросы завершаются в пределах 5 секунд, затем соединения
закрываются принудительно; WebSocket начинают закрываться сразу. Повторный
close ожидает тот же cleanup. Внешний watchdog CLI/standalone — 7 секунд;
он остаётся активным после cleanup, если пользовательский код удерживает процесс.

Выполнены отдельный code-simplifier, финальный craftsmanship/diff review
и независимое ревью. Исправлены коллизии native routes при нормализации
завершающего слеша, неверный Content-Length HEAD и преждевременное снятие
watchdog; регрессионные тесты подтвердили отказ до исправления и успех после.
Проверены реальные HTTP, SSE-дедлайн, пользовательский WebSocket, состояния
startup/readiness, dev/preview, перенесённый standalone и задержанный handler
после SIGTERM. Пример Kubernetes probes добавлен в SERVER.md.

Финальный `pnpm check`: **28/28 задач (18 из кеша)**, format/lint/build/typecheck,
**235 unit**, **102 integration/compatibility**, **36 Chromium-сценариев**,
установка и проверка **8 tarballs**. macOS arm64 / Bun 1.4.5 / pnpm 12.25.1.
Сохраняются три прежних lint info и предупреждение tsdown о TS 7.0.
Windows CI не запускался. Посторонние изменения сохранены; push не выполнялся.

## Production HTTP: кеши, сжатие и потоковый API — 2026-12-03

Реализован [согласованный набор](superpowers/specs/2026-12-03-production-http-design.md)
для preview и standalone: годовой immutable-кеш только для assets с contenthash
из метаданных компиляции, перепроверка остальных файлов, SHA-256 ETag для каждого
представления, Last-Modified, GET/HEAD/304 и одиночные byte ranges с If-Range.
HTML/JSON не получают долгий кеш; runtime JS и HTML с внешним префиксом всегда
no-store. Явный Cache-Control сохраняется в остальных случаях.

Brotli/gzip для подходящих текстовых ресурсов готовятся при build в закрытом
server/assets-*. Runtime JS/HTML сжимаются после подстановок при запуске.
Учтены q=0, wildcard, identity, Vary/CORS, MIME шрифтов/картинок, nosniff и 404
без кеширования. Предел 16 МиБ ограничивает временную память компрессора;
крупные файлы раздаются с диска без сжатия. dist считается неизменяемым снимком.

Backend и remote-server proxy сохраняют потоковую передачу запросов/ответов,
принудительно выставляют X-Accel-Buffering: no и отменяют upstream при уходе
клиента. 30-секундный дедлайн теперь действует только до получения заголовков;
idle timeout Bun отключён для запросов API-прокси. Это устраняет ограничение
потоков, отмеченное в предыдущем аудите. Внешним ingress Chef не управляет;
пример proxy_buffering/proxy_request_buffering off добавлен в SERVER.md.

Выполнены отдельный code-simplifier, финальный craftsmanship/diff review и
независимое ревью без существенных замечаний. Регрессии подтвердили реальные
HTTP-ответы build/preview/перенесённого standalone, gzip/Brotli, runtime env,
поток upload до его завершения и SSE через 31 секунду с отменой клиента.

Финальный `pnpm check`: **28/28 задач (18 из кеша)**, format/lint/build/typecheck,
**221 unit**, **100 integration/compatibility**, **36 Chromium-сценариев**,
установка и проверка **8 tarballs**. macOS arm64 / Bun 1.4.5 / pnpm 12.25.1.
Предыдущий прогон показал ложное срабатывание теста command-output на слово
private в /private/tmp; финальный прогон со штатным TMPDIR прошёл без изменений
того теста. Сохраняются три прежних lint info и предупреждение tsdown о TS 7.0.
Windows CI не запускался. Прежние изменения сохранены.

## Аудит архитектуры, безопасности и хардкода — 2026-12-03

Проверен код на базе c00beae. Исправления в рамках аудита не выполнялись.
Подтверждены отдельными воспроизведениями на временных проектах:

- Безопасность: `rsbuild.configure` → `server.allowedHosts: []` возвращает
  403 для frontend с посторонним Host, но backend-прокси отвечает 200, а HMR
  принимает соединение с тем же Host и посторонним Origin. Elysia обрабатывает
  эти пути до middleware Rsbuild; проверка должна охватывать внешний сервер.
- Защита сборки: `output.dir: ".git"` проходит валидацию и сборку; файл HEAD
  в одноразовом тестовом каталоге удаляется очисткой output. Проверка вложенности
  и единственного app.entry не защищает служебные каталоги проекта.
- Контракт артефакта: `output.distPath.js = "server"` даёт успешный build,
  но JS из HTML получает 404 в preview. Elysia исключает весь server/ из
  публичных файлов; конфликт с клиентскими assets не отклоняется при сборке.

Сохранённое ограничение: @a-b/c и @a/b-c дают один внутренний proxy path,
даже при разных абсолютных entry. Dev явно отклоняет такую пару; это уже
покрыто существующим тестом и не является новой регрессией. Публичный формат
scope-name согласован; внутреннюю идентичность proxy можно отделить от него.

Хардкод, требующий внимания при развитии: неизменяемый HTTP-таймаут 30 секунд
(включая потоковые ответы), внутренний Elysia.wrap и чтение MF _options.
Это ограничения и зависимость от закреплённого upstream, а не доказанные
уязвимости. В просмотренных исходниках не обнаружены захардкоженные секреты
или адреса конкретных организаций. Конфигурация и плагины остаются доверенным кодом.

Проверено на macOS arm64 / Bun 1.4.5: 211 unit-тестов, 0 ошибок; отдельные
сборки и HTTP/WS-воспроизведения перечисленных дефектов. Контракт allowedHosts
сверен с документацией Context7 и установленным Rsbuild 2.3.6. Полный pnpm check,
Chromium, аудит advisories зависимостей и Windows CI в этом аудите не запускались.

## Информативные сводки команд

Реализован [согласованный формат](superpowers/specs/2026-12-03-command-output-design.md):
общий заголовок Micro Chef с версией пакета для build/dev/preview/standalone,
mode/target/basePath, адреса и HMR, таблицы backend-прокси, ресурсов и API/WS
remotes, политика Cookie/Authorization и прямые entry. Длинные адреса
сохраняются; узкий TTY использует вертикальные записи. Userinfo/query/fragment
скрываются, env/options/headers/attributes не выводятся.

Build подписывает будущие маршруты и сообщает общий успех только после
сборки клиента и сервера. Dev показывает готовность один раз после listen,
сохраняя адреса Rsbuild. Preview/start используют снимок артефакта, overrides
host/port и актуальный deployment-префикс прямых remotes. LogLevel сохранён,
help/version не получают баннера. CLI-версия теперь берётся из package.json.

Выполнены code-simplifier, финальный craftsmanship/diff review и независимое
ревью. Регрессии подтвердили исправления двойного dev-заголовка, entry с
feature-префиксом, маскирования нестандартных URL и буквальных backend targets
с завершающим слешем. Маршрутизация и сетевое поведение не менялись.

Проверено на macOS arm64 / Bun 1.4.5: `pnpm check` — 28/28 задач (6 из кеша),
format/lint/build/typecheck, 211 unit-тестов, 99 integration/compatibility,
36 Chromium-сценариев и установка 8 tarballs. После косметической правки символа
заголовка повторно проверены summary-тесты, format и diff. Сохраняются три
прежних lint info и предупреждение tsdown о TypeScript 7.0. Windows CI не
запускался. Commit/push не выполнялись.

## Полный dev-прокси объявленных MFE

Реализован [контракт](superpowers/specs/2026-12-03-full-dev-remote-proxy-design.md):
`chef dev` автоматически проксирует сервер каждого объявленного remote.
Работают `appUrl` и обычные пути вроде `/demo-layout/api/events`, HTTP-методы,
тело, query и WebSocket. Cookie/Authorization и ответный Set-Cookie передаются
по умолчанию по согласованному dev-контракту; `serverProxy.credentials: false`
отключает их. Build сохраняет прежний opt-in и выключенные credentials.

Публичный маршрут определяется каталогом manifest; корневой entry получает
путь из имени remote. Пользовательские handlers и явные backends имеют приоритет,
вложенные remotes выбираются по наиболее длинному пути. Совпадающие mounts
и пересечение с непустым basePath host отклоняются до listen.

Выполнены code-simplifier, финальный craftsmanship review и diff review.
Независимое ревью выявило несовместимость публичных URL с более строгой схемой
пользовательских backends. Исправление отделяет внутренний transport от проверки
конфига; регрессия подтверждена RED→GREEN. Проверены `+`, `@`, percent-encoded
пути, выбор вложенного remote и приоритет локального обработчика.

Проверено на macOS arm64 / Bun 1.4.5: `TURBO_FORCE=true pnpm check` —
28/28 задач без кеша, format/lint/build/typecheck, 202 unit-теста,
95 integration/compatibility, 36 Chromium-сценариев и установка 8 tarballs.
Windows CI не запускался. Location/Cookie Path/Domain не переписываются;
сквозной remote HMR не гарантируется.

## Runtime-конфиг без отдельного запроса

Реализован [согласованный контракт](superpowers/specs/2026-12-03-embedded-runtime-config-design.md):
синхронный `getRuntimeConfig()` получает замороженные настройки своей компиляции.
При импорте функции B из A используется конфиг B, включая remote без HTML
и ленивые чанки. Старый `loadRuntimeConfig` и JSON endpoint удалены до публикации;
миграция описана в [RUNTIME-CONFIG.md](RUNTIME-CONFIG.md).

Rspack добавляет RuntimeModule и сохраняет список JS assets со слотом. Build
не читает значения env. Preview/standalone готовят отмеченные JS в памяти при
старте и принудительно отдают их с `no-store`; исходный dist не меняется.
Dev использует снимок env компилятора, сохраняемый при HMR. Значения изолированы
в runtime сборки, shared по-прежнему запрещён. Build-time SRI Rsbuild отклоняется;
статический CDN должен получать подготовленные ответы Chef, а не сырой dist.

Выполнены code-simplifier, финальный craftsmanship review и diff review.
Независимое ревью выявило inline runtime в HTML, SRI отдельного окружения,
пропуск нестандартных расширений JS и коллизию маркера с пользовательским
литералом. Исправления подтверждены регрессиями RED→GREEN. Слот проверяется
для каждого runtime, альтернативные кавычки минификатора поддерживаются.

Проверено на macOS arm64 / Bun 1.4.5: `TURBO_FORCE=true pnpm check` —
28/28 задач без кеша, format/lint/build/typecheck, 199 unit-тестов,
92 integration/compatibility, 36 Chromium-сценариев и установка 8 tarballs.
Проверены A → B без HTML B, ленивые чанки, пустой/отсутствующий конфиг,
вложенные remotes через proxy/feature prefixes в dev/preview/standalone,
HMR без смены страницы, повторный запуск с другими env, неизменность dist,
сериализация строк, no-store и ошибки запуска до listen.

Зафиксированные ограничения: в dev no-store действует на все ресурсы сборщика;
в production — только на подготовленные JS. Source maps изменённых
минифицированных runtime-файлов не пересчитываются, колонки после слота могут
смещаться. Сохраняются две прежние lint info и предупреждение tsdown о TypeScript 7.0.
Windows CI не запускался. Commit/push не выполнялись.

## Единая адресация приложения

Реализован согласованный [контракт](superpowers/specs/2026-12-03-application-addressing-design.md):
`appUrl` использует адрес собственной компиляции; runtime-конфиг теперь
встраивается в JS по описанному выше контракту.
`CHEF_APP_PREFIX` задаёт снимаемый ingress префикс приложения, а
`CHEF_DEPLOYMENT_PREFIX` — общий префикс окружения. `basePath` теперь монтирует
пользовательские Elysia-маршруты, static, runtime config и proxy remotes.
Миграция strip/preserve ingress описана в [DEPLOYMENT.md](DEPLOYMENT.md).

Переносимая сборка использует auto publicPath; переписываются только собственные
HTML assets. При CDN/неавтоматическом publicPath нужен `server.publicUrl`.
Shared runtime отклоняется, включая нативный MF override. `serverProxy` включает
отдельный API/WS транспорт объявленного remote; credentials требуют явного
opt-in, readonly resource proxy сохраняет прежнюю политику. Старый dev middleware
удалён, его проверки транспорта перенесены на общий handler.

Выполнены code-simplifier и финальный craftsmanship review. Независимое ревью
выявило scheme-like сегмент API, потерю serve/websocket/start/stop Elysia при
mount, поздний HMR override и неоднозначность служебных путей. Добавлены
воспроизводящие регрессии; все четыре замечания исправлены с RED→GREEN.
Сегмент `__chef` зарезервирован в mount/env/remote entries; нативный server.base
тоже проверяется. Отложенных замечаний итогового ревью нет.

Проверено на macOS arm64 / Bun 1.4.5: `TURBO_FORCE=true pnpm check` —
28/28 задач без кеша, format/lint/build/typecheck, 201 unit-тест,
87 integration/compatibility, 35 Chromium-сценариев и установка 8 tarballs.
Сценарии включают root/strip/preserve, два feature-префикса одной сборки,
dev/preview/standalone, вложенные remotes без HTML, отдельный normal remote
в feature host, API/runtime config/CSS/chunks, HMR с поздним native override,
CDN, credentials и WebSocket. Упаковочный consumer использует публичный appUrl.
Сохраняются прежние две lint info и предупреждение tsdown о TypeScript 7.0.
Windows CI и реальный Kubernetes-кластер не проверялись. Коммит/push не выполнялись.

## Публичный runtime-конфиг (предыдущий JSON-контракт)

Добавлены явная карта `runtimeConfig` на env запуска и JSON endpoint
`<basePath>/chef-runtime.json`, общий для dev/preview/standalone. Клиентский
`loadRuntimeConfig` использует publicPath своей сборки или явный URL;
HTML bootstrap не требуется. Build сохраняет только имена env. Отсутствующие
переменные останавливают запуск; пустые строки допустимы. Ответы no-store,
CORS/CSP, кеширование успешных запросов и повтор после ошибок проверяются.
Контракт и ConfigMap — [RUNTIME-CONFIG.md](RUNTIME-CONFIG.md).

Проверены разные env одной сборки, перенесённый standalone без исходников,
вложенные remotes без HTML через префиксы и proxy, cross-origin и host без
meta-тега. Выполнены code-simplifier, финальный craftsmanship и diff review.
Независимое ревью выявило конфликт endpoint с завершающим слешем при loose
routing Elysia; исправление подтверждено RED→GREEN с сохранением strictPath.
Изначально prefix всего экземпляра Elysia отклонялся; единая адресация выше
заменила это ограничение: пользовательский prefix вложен в basePath,
служебный endpoint остаётся непосредственно под basePath.

Полный `TURBO_FORCE=true pnpm check` прошёл на macOS arm64 / Bun 1.4.5:
28/28 задач без кеша, format/lint/build/typecheck, 186 unit-тестов,
85 integration/compatibility, 27 Chromium-сценариев и установка 8 tarballs
с новым клиентским API и публичными декларациями. Сохраняются прежние
предупреждение tsdown о TypeScript 7.0 и две lint info. Windows CI и реальный
Kubernetes-кластер не проверялись. Коммит и push не выполнялись.

## Runtime-префикс стенда

Добавлены @micro-chef/runtime и deploymentPath, meta bootstrap, серверная
подготовка HTML и MF runtime plugin для вложенных remotes без HTML. Префикс
задаётся через CHEF_DEPLOYMENT_PREFIX при запуске; build остаётся переносимым.
Общий неизменяемый контекст работает между отдельно собранными копиями runtime
без federation.shared. Внешний роутер снимает префикс, внутренние серверные
пути сохраняются. OpenAPI-плагин не изменён. [Контракт](DEPLOYMENT.md).

Пройден RED→GREEN для путей, HTML, gzip/deflate/Brotli, общей копии контекста,
HMR и Chromium host → layout → remote без HTML. Одна сборка проверена в root
и под двумя префиксами в preview/standalone и с --proxy-remotes; dev проверен
отдельно. Подтверждены глубокая навигация, CSS/чанки, API-прокси, CSP и HMR
без перезагрузки через gateway. Отсутствующий bootstrap — явная ошибка.
Независимое ревью выявило потерю префикса в dev redirect на basePath;
исправление подтверждено regression-тестом и повторным ревью.

Выполнены code-simplifier, финальный craftsmanship и diff review. Полный
`pnpm check` прошёл на macOS arm64 / Bun 1.4.5: 28/28 задач (20 из кеша),
format/lint/build/typecheck, 177 unit-тестов, 84 integration/compatibility,
26 Chromium-сценариев и установка 8 tarballs с импортом runtime в consumer.
Сохраняются прежние предупреждение tsdown о TypeScript 7.0 и две lint info.
Windows CI не запускался. Push не выполнялся.

## OpenAPI-клиенты через Kubb

Добавлен опциональный пакет `@micro-chef/plugin-openapi`: команда `chef openapi`
и автоматическая генерация перед dev/build. Callback schema получает итоговый
backend после пресетов/трансформеров; outputDir задаёт общий каталог или точный
путь через callback. Всегда генерируются TypeScript и fetch, дополнительно —
Faker, React Query и MSW по прямым зависимостям приложения. MSW без Faker работает
с передаваемыми данными. Preview/help не запускают генератор.

Каталоги проверяются до генерации, пользовательские файлы не перезаписываются.
Управляемый результат заменяется после успешной генерации, устаревшие файлы
удаляются. Клиенты и MSW используют backend.from; servers из OpenAPI не обходят
прокси и не добавляют внутренние адреса в runtime. URL схемы и ответы ошибок
не выводятся даже в debug. Подробный контракт — [OPENAPI.md](OPENAPI.md).

Закреплены Kubb/adapter 5.29.3, TS 6.0.5, fetch 6.7.5, React Query 5.14.4,
Faker 5.6.7 и MSW 6.3.9 (версии генераторов). Реальные файлы компилируются во всех
8 комбинациях зависимостей с Faker 10.6.0 / React Query 5.108.4 / MSW 3.0.8.
MSW 2 не поддерживается выбранным генератором. Context7 не нашёл Kubb;
API проверен по официальной документации и установленным пакетам.

Проведены отдельный code-simplifier и финальный craftsmanship/diff review.
Независимое ревью выявило override через operation servers и коллизии регистра
каталогов; оба замечания исправлены с RED→GREEN тестами. Также проверены реальный
HTTP-вызов клиента, отмена, несколько backend, schema failure, symlink root,
CLI help, трансформеры и build с импортом ещё не сгенерированного клиента.

Полный `pnpm check` прошёл на macOS arm64 / Bun 1.4.5: 25/25 задач (18 из кеша),
format/lint/build/typecheck, 167 unit-тестов (19 новых), 84 integration/compatibility,
20 Chromium-сценариев и установка 7 tarballs с реальным `chef openapi`.
Сохраняются предупреждение tsdown о TypeScript 7.0 и две прежние lint info
в elysia.test.ts. Установка сообщает peer issues @emnapi/core/@emnapi/runtime;
проверки прошли. Windows CI не запускался. Коммит/push не выполнялись.

## WebSocket в backends

Добавлен общий WebSocket relay для dev, preview и standalone без новых полей
конфигурации и зависимостей. Сохраняются выбор backend, замена префикса, query,
request credentials/Origin, subprotocol, текстовые и бинарные сообщения.
Пользовательские Elysia-маршруты и HMR сохраняют приоритет. Handshake ограничен
30 секундами, очереди — 1 MiB на направление; shutdown очищает активные и
ожидающие подключения. Подробнее — [SERVER.md](SERVER.md#backend-прокси).

Подтверждён RED→GREEN сетевого теста; локально проходят сценарии заголовков,
неизменённых JSON/числовых/пустых строк, бинарных сообщений, ошибок, закрытия
обеими сторонами и отмены pending handshake при shutdown. Интеграция проверила
dev, preview и перенесённый standalone без исходников. Проведены отдельный
проход code-simplifier, финальный craftsmanship review и проверка diff.
Полный `pnpm check` прошёл на macOS arm64 / Bun 1.4.5: 22/22 задач (12 из кеша),
format/lint/build/typecheck, 148 unit-тестов, 82 integration/compatibility,
20 Chromium-сценариев (включая HMR) и установка 6 tarballs. Сохраняются
предупреждение tsdown о TypeScript 7.0 и две прежние lint info в elysia.test.ts.
Windows CI не запускался. Коммит/push не выполнялись.

## Строковые атрибуты фронтов и бэкендов

Добавлен необязательный attributes у app, объектных federation.remotes и backends.
Значения — только строки; пустые строки и пробелы сохраняются. Метаданные проходят
ранние и итоговые схемы, пресеты, трансформеры и доступны обработчикам плагинов.
Словарь app.attributes заменяется целиком при наследовании, {} очищает его;
массивы remotes/backends сохраняют прежнее правило замены. Итоговые атрибуты
заморожены. Backend-нормализация и серверный снимок сохраняют метаданные.
Core, разрешение URL и протокол MF не менялись; новых зависимостей нет.

Подтверждён RED→GREEN для приёма/валидации атрибутов; проверен обработчик
Chef-плагина, читающий преобразованные атрибуты. Выполнены отдельный проход
code-simplifier, финальный craftsmanship review и проверка diff.
`pnpm check` прошёл на macOS arm64 / Bun 1.4.5: 22/22 задач (13 из кеша),
format/lint/build/typecheck, 143 unit-теста, 82 integration/compatibility,
20 Chromium-сценариев и установка 6 tarballs. Сохраняется предупреждение tsdown
о генераторе деклараций TypeScript 7.0. Windows CI не запускался.
Коммит/push не выполнялись.
Контракт и примеры — [CONFIGURATION.md](CONFIGURATION.md#атрибуты-фронтов-и-бэкендов).

## Анализ сборки Rsdoctor

Добавлен `chef build --rsdoctor`: стандартный backend лениво загружает
`@rsdoctor/core` 2.0.4 и сохраняет brief HTML-отчёт в
`<root>/.rsdoctor/rsdoctor-report.html`. Браузер автоматически не открывается,
процесс завершается после сборки. Обычная сборка и false не включают анализ;
dev/preview отклоняют флаг. Core и ChefConfig не расширялись.
Каталог исключён из Git и находится вне обычного dist.

Проверены RED→GREEN, реальная MF-сборка с --out-dir и пробелами в пути,
серверные артефакты, help, отдельный пример remote, code-simplifier и финальный
craftsmanship/diff review. `pnpm check` прошёл на macOS arm64 / Bun 1.4.5:
22/22 задач (9 из кеша), format/lint/build/typecheck, 137 unit,
82 integration/compatibility, 20 Chromium и установка 6 tarballs.
Сохраняется предупреждение tsdown о генераторе деклараций TypeScript 7.0.
Windows CI не запускался.

Особенность upstream 2.0.4: даже с disableClientServer внутренний сервер
временно стартует и затем закрывается; для сборки нужны разрешённые локальные
сокеты. Отчёт анализирует клиентский Rspack bundle, без просмотра исходников
в brief-режиме; серверная Bun-сборка не профилируется.
Контракт: [Rsdoctor](superpowers/specs/2026-12-02-rsdoctor-design.md).
Существующие изменения STATUS сохранены. Коммит/push не выполнялись.

## Прокси микрофронтов в build

Добавлен `chef build --proxy-remotes`. Он использует `federation.devOrigin`
и абсолютные entry как в dev, подменяет browser entry на `/__chef/remotes/`
и сохраняет маршруты в серверном артефакте. Preview и перенесённый standalone
используют снимок сборки. Обычный build сохраняет прежние entry и не добавляет
прокси; статическому хостингу нужен внешний сервер с соответствующими маршрутами.
Типы по-прежнему используют typesOrigin при build.

MF владеет разрешением remotes; Rsbuild передаёт `ResourceProxy[]` серверному
провайдеру. Общий потоковый Fetch-обработчик и фильтрация hop-by-hop headers
вынесены в @micro-chef/server; dev использует небольшой Node HTTP адаптер.
Сохранены GET/HEAD, query, исходное кодирование, отмена и запрет redirect;
credentials host и Set-Cookie upstream не передаются. Core не зависит от
federation. Исправлена скрытая диагностика расширений: сообщение и exitCode
известного ChefError сохраняются вместе с владельцем; произвольные ошибки
не раскрываются без debug.

Новые integration-тесты сначала падали из-за отсутствующего флага. Проверены
build help, отказ при отсутствии upstream, обычный build, preview после
изменения исходного конфига и перенос standalone без исходников. Chromium
проверил dev и production preview: именованный, custom и абсолютный remote,
CSS и динамические чанки без CORS, basePath host и query entry. Проверены
изоляция credentials, сжатые ответы, пути, 304/405/502 и отмена потока.

Выполнены отдельный code-simplifier, финальный craftsmanship/diff review
и независимое ревью без замечаний. `pnpm check` прошёл на macOS arm64:
**22/22 задач без кеша**, format/lint/build/typecheck,
**217 unit/compatibility/integration tests**, **20 Chromium scenarios**,
установка и проверка **6 tarballs**. Windows CI не запускался. Сохраняются
прежнее предупреждение tsdown о TypeScript 7.0 и две lint info в elysia.test.ts.
Существующее изменение STATUS о Bun lint сохранено. Коммит/push не выполнялись.
Контракт: [build-прокси](superpowers/specs/2026-12-02-build-remote-proxy-design.md).

## Общая CSP в Elysia

Управляемая security.csp теперь применяется к HTTP-ответам всего приложения
Elysia в dev, preview и standalone: пользовательским маршрутам, frontend,
ошибкам, редиректам и backend-прокси. Rsbuild передаёт типизированный CspHeader
через серверный контракт; production использует снимок сборки. Существующие
политики сохраняются и действуют совместно, одинаковая политика не дублируется.
Статусы, MIME, cookies, сжатые байты и потоковые тела сохраняются.

Общий обработчик изолирован в plugin-elysia/src/csp.ts и использует внутренний
wrap Elysia 1.4.32. Независимое ревью обнаружило обходы при отключённом AOT
и прямых Bun serve.routes/serve.error, а также потерю MIME при пересоздании
Response. Исправления подтверждены RED→GREEN: неподдерживаемые настройки
отклоняются до запуска, заголовок добавляется к исходному ответу; immutable
headers обрабатываются отдельно. Ошибки Bun вне Elysia остаются за границей
слоя. Автоматический ETag литеральных маршрутов Elysia отключается вместе
с native static optimization; явные ETag/304 и frontend-кеширование сохранены.

Выполнены отдельный code-simplifier, финальный craftsmanship review,
независимое повторное ревью без блокирующих замечаний и проверка diff.
Финальный pnpm check на macOS arm64 прошёл: 22/22 задач (12 из кеша),
format/lint/build/typecheck, 134 unit, 78 integration/compatibility,
19 Chromium scenarios и 6 tarballs. Проверены custom HTML CSP в браузере,
перенос standalone без исходного серверного модуля, обе формы configure,
async plugins, early/error/204/304, proxy, opaque bodies и WebSocket/HMR.
Сохраняются две прежние lint info. Windows CI не запускался.
Контракт и ограничения —
[SERVER.md](SERVER.md#content-security-policy),
[CONFIGURATION.md](CONFIGURATION.md#content-security-policy).

## CSP с разрешёнными источниками

Реализован утверждённый security.csp в chef.config.ts: true/объект включает
ограничивающую allowlist CSP, false/отсутствие поля сохраняет прежний режим.
Типизированные директивы заменяют списки источников, [] означает none;
reportOnly переключает заголовок без блокировки. Пресеты объединяют директивы
по именам; отключение/true сбрасывает старые разрешения. Полная Chef-схема
остаётся в CLI, CSP-контракт/сериализация — в server, Core не менялся.

Rsbuild передаёт CSP в dev и серверный build snapshot; preview/перенесённый
standalone используют политику сборки. Dev добавляет только CSS inline и
конкретный HMR endpoint для не переопределённых директив, без unsafe-eval.
HMR учитывает native-нормализацию, placeholder <port>, кодирование разделителей
пути и явный connectSrc. CSP host действует на загруженный remote;
домены federation автоматически не добавляются. При раздаче dist через
внешний nginx/CDN заголовок должен выставлять владелец размещения.

Chromium воспроизвёл наследование worker-src от script-src: обещанный запрет
workers обеспечен явным worker-src none. Независимое ревью выявило поздние
hooks, HMR edge cases и регистр none; все замечания исправлены с RED→GREEN.
Управляемый заголовок проверяется перед компиляцией, сохранением production
snapshot и после запуска dev; ошибки освобождают созданные серверы/порты.
Выполнены отдельный code-simplifier, финальный craftsmanship review и diff.

Финальный pnpm check прошёл на macOS arm64: 22/22 задач (7 из кеша),
format/lint/build/typecheck, 122 unit, 74 integration/compatibility,
17 Chromium scenarios и 6 tarballs, включая публичные CSP-типы.
Проверены внешние картинки/скрипты, inline/eval/Worker, reportOnly,
MF с динамическими чанками, React Fast Refresh, CSS HMR и перенос standalone.
Сохраняются две прежние lint info. Windows CI не запускался.
Прежняя запись STATUS сохранена.
Контракт и примеры — [CONFIGURATION.md](CONFIGURATION.md#content-security-policy),
[дизайн](superpowers/specs/2026-12-02-csp-design.md).

Обновлено: 2026-12-02. Рабочая ветка: `feat/mvp`, базовая — `master`.

## Один пресет и наследование

`presets` заменён одиночным `preset`; `ChefPreset.extends` задаёт одного
родителя. Настройки объединяются от дальнего родителя к потомкам, затем
применяются проект, трансформеры и явные CLI overrides. Плагины и трансформеры
добавляются в этом порядке; замены плагинов по id нет, дубликаты — ошибка.
Без `preset` сохраняется стандартный набор; `preset: {}` явно отключает его.

CLI итеративно проверяет и раскрывает цепочку. Циклы, массивы, неверные
родители и старое `presets` отклоняются до трансформеров/setup. Диагностика
сохраняет вложенный путь без значений; родители не мутируются. Core и
backend-контракты не менялись. Мигрированы unit/integration fixtures,
tarball consumer, README и подробная документация.
Контракт: [наследование пресетов](superpowers/specs/2026-12-02-single-preset-design.md).

Выполнены RED→GREEN для нового контракта, отдельный code-simplifier и финальный
craftsmanship/diff review. `TURBO_FORCE=true pnpm check` прошёл на macOS arm64 /
Bun 1.4.5: 22/22 задач без кеша, format/lint/build/typecheck, 108 unit-тестов,
67 integration/compat-тестов, 11 Chromium scenarios и 6 tarballs. Проверены
циклы, цепочка из 12 000 пресетов, повторное использование родителей, порядок
наследования и сохранение ошибок графа плагинов. Осталось прежнее предупреждение
tsdown о генераторе деклараций для TypeScript 7.0. Windows CI не запускался.
Независимое ревью выявило два дефекта, оба воспроизведены и исправлены через
RED→GREEN: Promise/экземпляры классов больше не принимаются за пустой пресет;
вложенные настройки копируются перед трансформерами, чтобы переиспользуемый
родитель сохранял свои данные. Экземпляры плагинов и функции не клонируются.
После исправлений повторены simplification/craftsmanship review и полный
прогон, результаты выше относятся к окончательному состоянию.
Существовавшие правки STATUS сохранены; коммит/push не выполнялись.

## Статические файлы public

Проверена существующая поддержка `public/` стандартным backend Rsbuild:
dev раздаёт файлы и читает их изменения, build копирует содержимое в output,
preview и standalone Elysia обслуживают копию без исходной папки.
Runtime-изменения не потребовались. Контракт описан в README и SERVER.md.

Добавлены HTTP-интеграции для корня и basePath `/demo/shell`: вложенные файлы,
обновление в dev, содержимое сборки, GET/HEAD, MIME и 404 в preview.
Существующий тест переноса production-артефакта дополнен файлом из public.
Проведены code-simplifier, финальный craftsmanship review и проверка diff.

`pnpm check` прошёл на macOS arm64 / Bun 1.4.5: 22/22 задач (18 из кеша),
67 integration/compat tests, 11 Chromium scenarios, проверка 6 tarballs,
format/lint, build/typecheck и unit. HTTP-проверки выполнены вне sandbox;
Bun запущен из установленного pnpm-пакета, поскольку отсутствовал в PATH.
Windows CI не запускался. Прежняя правка STATUS о Bun lint сохранена.
Коммит/push не выполнялись.

## Target назначения сборки

Добавлен глобальный `--target standalone|kubernetes`, по умолчанию standalone.
Target независим от command/mode, не меняет env-файлы, компиляцию или output.dir.
CLI экспортирует ChefTarget и ChefConfigContext; target доступен фабрике
chef.config.ts, configTransformers и chef.env.ts, включая проектную справку.
Значения target принадлежат CLI; Core только резервирует имя глобальной опции.
Backend-адреса по-прежнему вычисляются при build и сохраняются в артефакте.

Регрессионные parser/context/reservation тесты сначала падали, после реализации
проходят. Сквозные проверки подтверждают разные backend-пути для двух target
при одном mode, сохранение build-настроек при preview с другим target и после
переноса standalone без исходников. Исправлен вывод списка общих параметров
в командной справке: helpInformation не включал footer addHelpText.

Выполнены отдельный code-simplifier, craftsmanship review, независимое ревью
и проверка diff. Финальный `pnpm check` прошёл на macOS arm64: 22/22 задач
(15 из кеша), format/lint/build/typecheck, 102 unit и 65 integration/compatibility,
11 Chromium scenarios, установка и проверка публичных типов шести tarballs.
Windows CI не запускался. Существующая запись о Bun lint сохранена.
Коммит/push не выполнялись. Контракт: [target](superpowers/specs/2026-12-02-build-target-design.md).

## Проверка перехода с Biome на Bun lint

Переход запрошен пользователем 2026-12-02. Проверен стабильный Bun 1.4.5
(revision a7733435c): `bun lint --help` вне проекта возвращает
`Script not found "lint"`; в списке встроенных команд lint отсутствует.
На момент проверки npm dist-tag latest также указывает на 1.4.5.
Актуальная документация описывает lint, но это не подтверждает его наличие
в закреплённом стабильном бинарнике.

Платформенный npm-пакет `@oven/bun-darwin-aarch64` версии
`1.4.5-canary.20261201.1+eb0ed8a` содержит бинарник, сообщающий версию 1.4.6,
с работающим `bun lint`. Проверка 132 файлов с `--no-script --max-warnings 0`
и правилом `curly: [error, all]` нашла одно предупреждение no-empty
в tests/integration/support.ts (ожидание готовности сервера), ошибок нет.
Команда завершилась неуспешно из-за запрета предупреждений.

Миграция пока не выполнена: требуется решение о переходе runtime разработки
и CI на предварительный релиз. Biome и конфигурация проекта сохранены.
Проверен только lint на macOS arm64; полный pnpm check и Windows CI
для canary не запускались.

## Строковое значение backends.to

По запросу пользователя удалён transform поля to: разбор URL, ограничения
протокола/credentials/query/fragment и нормализация завершающих слешей.
Остаётся проверка на string с русской ошибкой типа; значение сохраняется как есть.
Проверки from, дубликатов и структуры конфигурации сохранены. HTTP-прокси
напрямую дописывает суффикс и query, поэтому завершающий слеш to сохраняется
и может образовать двойной слеш в запросе.

Обновлены schema/HTTP/CLI-тесты и документация. Регрессия сохранения строки
сначала падала; после пересборки проходит. Удалён неиспользуемый текст ошибки,
выполнены code-simplifier, craftsmanship review и проверка diff.
Финальный `pnpm check` прошёл на macOS arm64: 22/22 задач (15 из кеша),
format/lint/build/typecheck, unit/integration, 11 Chromium scenarios и 6 tarballs.
Windows CI не запускался. Предыдущие правки путей сохранены; коммит/push не выполнялись.

## Пути remote через дефис

Автоматические пути из `@scope/name` теперь используют `scope-name`: `@` удаляется,
разделитель `/` заменяется на `-`. Manifest и получение типов используют
`/scope-name/mf-manifest.json`, dev-прокси — `/__chef/remotes/scope-name/`.
Явные entry/basePath и scoped-импорты сохраняются. Совпадающие dev-пути разных
имён отклоняются с понятной ошибкой вместо обращения к неверному upstream.

Регрессионные проверки путей и коллизий сначала падали, после исправления проходят.
Выполнены отдельный code-simplifier, итоговый craftsmanship review и проверка diff.
`pnpm check` прошёл на macOS arm64: 22/22 задач (12 из кеша), format/lint,
build/typecheck, unit/integration, 11 Chromium scenarios и 6 tarballs.
Windows CI не запускался. Коммит/push не выполнялись.

## Dev-прокси без ограничения publicPath

По запросу пользователя удалена проверка manifest на publicPath auto и запрет
getPublicPath. Прокси передаёт manifest потоком без разбора и изменения содержимого,
сохраняя исходное кодирование; явные адреса ресурсов остаются на стороне remote.
Регрессионный HTTP-тест сначала получил 502 вместо 200, затем прошёл для
абсолютного/относительного publicPath, getPublicPath и отсутствующих полей.
Сохранены проверки HEAD, сжатия, статусов, ограничений маршрутов и отмены.

Выполнены code-simplifier, финальный craftsmanship review и проверка diff.
`pnpm check` прошёл на macOS arm64: 22/22 задач (12 из кеша), format/lint,
build/typecheck, unit/integration, 11 Chromium scenarios и 6 tarballs.
Windows CI не запускался. Прежние незакоммиченные правки сохранены;
коммит/push не выполнялись.

## Нейтральные примеры и тестовые данные

Удалены привязки примеров к предметной области конкретного рабочего проекта.
Префикс приложения заменён на `/demo/shell`, демонстрационный remote — на
`widgets`, шаблон backend-хоста — на `API_HOST`. Обновлены README, серверная
документация, конфигурационные примеры, дизайны, план и тестовые данные.
В AGENTS.md закреплено использование нейтральных названий. Runtime-логика
не менялась; проверены согласованность путей, импортов и ожидаемых запросов.

На macOS arm64 прошли format/lint/typecheck, сборка пакетов (5 из 6 задач
из кеша), 14 config tests и 8 Chromium scenarios для basePath и federation.
Браузерные тесты запущены вне sandbox для доступа к локальным портам.
Сохраняются две прежние lint info. Полный `pnpm check` и Windows CI
в этой задаче не запускались. Коммит/push не выполнялись.

## Исправления архитектурного аудита

Три сабагента реализовали независимые исправления и перекрёстно проверили
изменения; основной агент исправил HTTP-мост и проверил общий diff относительно
снимка рабочего дерева до задачи. Прежние незакоммиченные изменения сохранены.

- output.dir и --out-dir стали единственным источником корня frontend/server
  build и preview. Проверяются configure, normalized Rsbuild/environment roots
  и native output.path перед созданием компилятора, очисткой и записью файлов.
  Эквивалентные относительные пути допустимы; пути JS/CSS внутри root свободны.
- Core получает таблицу владельцев зарезервированных команд от CLI и больше
  не знает ID Rsbuild. CLI сохраняет резервы build/dev/preview, aliases и
  отделение сторонних options от backend overrides.
- Production сохраняет явный Cache-Control независимо от регистра заголовка.
- Ошибки Bun.build показывают native diagnostics с файлом, строкой и source
  frame без необходимости --debug; снимок конфигурации не выводится.
- Dev HTTP-мост сохраняет исходные representation bytes и headers, включая
  gzip/zstd/неизвестное кодирование, cookies и HEAD; фильтрация hop-by-hop
  headers общая с backend-прокси. Ранее неизвестное кодирование терялось.
- MF-проверка использует публичный PLUGIN_NAME из того же ленивого импорта
  вместо magic string; значение сверено с реальным native instance 2.9.4.
  Отключение lazy compilation для dev exposes и локальный HMR-мост сохраняются
  как необходимые адаптеры; сквозной remote HMR по-прежнему не гарантируется.

Регрессионные тесты сначала воспроизвели ошибки, затем прошли на исправлениях.
Выполнены code-simplifier, craftsmanship и независимое ревью; существенных
замечаний не осталось. Заключительный `TURBO_FORCE=true pnpm check` прошёл
на macOS arm64: **22/22 задач без кеша**, format/lint/build/typecheck,
**163 unit/compatibility/integration tests**, **11 Chromium scenarios**,
**6 tarballs**. Windows CI не запускался. Сохраняются прежние предупреждение
TypeScript 7.0/tsdown и две lint info в integration/elysia.test.ts.
Коммит/push не выполнялись.

## Архитектурный аудит

Проверено текущее рабочее дерево, включая незакоммиченные изменения. Модульная
основа сохранена: Core не импортирует backend, серверный провайдер отделён от
Rsbuild, setup и выполнение разделены, cleanup принадлежит сессии. Основной
долг находится на стыках конфигурации, сборщика и серверного артефакта.

На этапе аудита воспроизведены дефекты; исправления описаны выше:

- Изменение `output.distPath.root` через `rsbuild.configure` создаёт frontend и
  сервер в новом каталоге, но `preview` ищет артефакт по исходному `output.dir`.
- Production static handler заменяет явный `Cache-Control: no-store` на
  `no-cache` для HTML вместо сохранения пользовательского заголовка.
- Ошибка импорта в `chef.server.config.ts` при build не показывает отсутствующий
  модуль даже с `--debug`: вложенная диагностика Bun теряется за `Bundle failed`.

Архитектурные риски: Core резервирует команды по конкретному ID `chef:rsbuild`;
CLI также использует этот ID для выбора overrides. MF-адаптер зависит от имени
нативного плагина, а dev содержит отдельный HTTP/WebSocket-мост. Эти места
требуют проверки при обновлении зависимостей. Проверка zstd через полный
dev-мост прошла; предполагаемая порча zstd не подтвердилась.

Свежий `TURBO_FORCE=true pnpm check` прошёл на macOS arm64: **22/22 задач без
кеша**, format/lint/build/typecheck, **140 unit/compatibility/integration tests**,
**11 Chromium scenarios**, **6 tarballs**. Windows CI в рамках аудита не
запускался. На момент аудита исходники не менялись; последующие исправления описаны выше. Коммит/push не выполнялись.

## Dev-прокси микрофронтов

Реализован `federation.devOrigin`: строковые remotes и entry от `/` используют
общий origin, абсолютный entry конкретного MFE имеет приоритет. В dev browser
entry заменяется локальным маршрутом для каждого remote; при assetPrefix auto
manifest, JS/CSS и динамические чанки проходят через origin host. Без devOrigin
относительный entry в dev даёт понятную ошибку. Для типов в dev используется
`typesOrigin ?? devOrigin`; build/types/preview сохраняют прежний контракт.

MF-плагин регистрирует защищённый Rsbuild-плагин, который компонует server.setup
после пользовательского configure. Core и Elysia/server-контракт не менялись.
Прокси ограничен GET/HEAD и настроенными каталогами, сохраняет query/status,
потоково передаёт исходные байты ресурсов, включая manifest. Redirect отклоняется;
304 сохраняется. Отмена закрывает upstream;
ошибки не раскрывают адреса/секреты. Cookies/Authorization host не пересылаются.

Manifest с любым publicPath/getPublicPath передаётся без проверки и изменения.
Явные адреса remote могут вести напрямую на другой origin. Браузер воспроизвёл
зависание lazy compilation: trigger обращался к host; для dev-приложений с exposes
lazy compilation теперь отключена, чанки собираются заранее. Host без exposes
сохраняет прежнее поведение. Сквозной remote HMR/WebSocket, транзитивное
обнаружение remotes и произвольные CDN-сборки не входят в гарантии.

Проведены отдельный code-simplifier, craftsmanship, независимое ревью и diff
относительно сохранённого состояния до задачи. Замечания о замене server.setup
и повреждении zstd-ресурсов воспроизведены и исправлены. Покрыты HEAD, gzip/zstd,
encoded paths, запрет подмены upstream, redirect/304/404/502, потоковая выдача и
отмена. Chromium проверил три remote без CORS: общий origin, custom entry и
абсолютный другой origin, CSS, динамический import и вложенный URL host.

Заключительный `TURBO_FORCE=true pnpm check` прошёл на macOS arm64:
**22/22 задач без кеша**, format/lint/build/typecheck,
**140 unit/compatibility/integration tests**, **11 Chromium scenarios**,
**6 tarballs**. Windows CI не запускался. Сохраняются прежние предупреждение
TypeScript 7.0/tsdown и две lint info в integration/elysia.test.ts.
Прежние незакоммиченные изменения сохранены; коммит/push не выполнялись.
Контракт — [dev-прокси](superpowers/specs/2026-12-02-federation-dev-proxy-design.md).

## Отдельный chef.server.config.ts

Реализован необязательный серверный модуль в root проекта, общий для dev и
production. Default export — объект с configure(app, context), helper —
`defineServerConfig` из отдельного `@micro-chef/cli/server`. Build включает
модуль и зависимости, но не исполняет его. Preview/standalone запускают
собранный модуль, исходники после переноса dist не нужны.

Inline server.configure удалён с ошибкой миграции. Данные обработчиков
передаются через JSON server.options → context.options, проходят пресеты и
трансформеры и сохраняются при build. Общая схема принадлежит серверному
пакету; options глубоко заморожены в обоих режимах. Циклы, Symbol, -0,
ключи `__proto__` и не-JSON значения отклоняются без молчаливой потери данных.
Прямой buildProduction также проверяет снимок; fallback к исходному конфигу
удалён. Backend URL/host/port по-прежнему фиксируются при сборке.

AST-проекция и ts-morph удалены вместе с лишними зависимостями lockfile.
Серверная сборка запрещает импорт активного основного конфига по realpath,
включая альтернативный --config и symlink. Некорректный default export,
включая undefined, отклоняется и в dev, и при production-запуске. Глобальная
и проектная справка не импортируют серверный модуль; preview не загружает его
текущий исходник. Примеры, API-типизация и tarball consumer мигрированы.

Проведены code-simplifier, craftsmanship, независимое ревью и финальный diff
review. Замечания ревью воспроизведены RED→GREEN tests и исправлены.
Заключительный `TURBO_FORCE=true pnpm check` прошёл на macOS arm64:
**21/21 задач без кеша**, format/lint/build/typecheck, **135 unit/compatibility/
integration tests**, **10 Chromium scenarios**, **6 tarballs**.
После удаления AST-тестов счётчик отражает новый контракт. Windows CI не
запускался; изменение server config требует перезапуска dev. Остаются прежние
предупреждение tsdown о TypeScript 7.0 и две lint info в integration/elysia.test.ts.
Коммит/push не выполнялись. Контракт и миграция — [SERVER.md](SERVER.md).

## Пресеты конфигурации и ранние трансформеры (предыдущий этап)

Серверная часть описанного ниже этапа заменена отдельным модулем выше.

Реализован новый контракт: `presets` — плоские части конфига, `definePreset`
сохраняет типизацию, `configTransformers` выполняются последовательно перед
любым setup. Старые `preset` и `chefConfigPoint` удалены. Core не изменён.
Без presets включается стандартный; явный массив заменяет его, включая `[]`.
Известные секции объединяются на один уровень, массивы/словари настроек
заменяются, plugins/transformers дописываются. Deep merge и вложенных presets нет.

Порядок: defaults → пресеты → проект → трансформеры → полная валидация →
граф/setup → разбор команды → явные CLI overrides и повторная проверка.
Трансформер может заполнить app, поменять plugins и включение MF до setup.
Проектный help выполняет цепочку, глобальные help/version обходят проект.
Ошибки внешнего resolver не раскрываются даже в debug; поддерживается отмена.
Источник URL и шаблонизатор остаются пользовательскому коду.

Backend URL и host/port фиксируются при build; preview/standalone используют
снимок, явные host/port overrides имеют приоритет. Обработчики из обычных
пресетов сохраняются в production, в том числе из импортированных именованных
`definePreset`. Прямой buildProduction без снимка backends сохраняет прежний
fallback. Произвольные callback, созданные трансформером, не сериализуются:
server.configure следует задавать в исходном конфиге или пресете.

Выполнены отдельный code-simplifier, craftsmanship review, независимое ревью
и проверка diff. Регрессионными RED→GREEN tests закрыты TypeScript-обёртки и
spread в пресетах, shadowing имён helper, разрушение self-referencing closure,
скрытие ошибочных регистраций при отключении MF. Непрозрачные/self-referencing
пресеты сохраняются целиком; оставшиеся зависимости от компилятора отклоняются
серверной сборкой. Полный контракт и миграция — [CONFIGURATION.md](CONFIGURATION.md).

Заключительный `TURBO_FORCE=true pnpm check` прошёл на macOS arm64:
**21/21 задач без кеша**, format/lint/build/typecheck, **142 unit/compatibility/
integration tests**, **10 Chromium scenarios**, установка/сборка/декларации
**6 tarballs** с новым публичным API. Windows CI не запускался.
Сохраняются предупреждение tsdown о TypeScript 7.0 и две прежние lint info
в integration/elysia.test.ts. Browser HMR использует отдельный порт 31966,
устраняющий воспроизведённый конфликт с integration. Коммит/push не выполнялись.

## Переименование в Микро Шеф

По запросу пользователя проект называется «Микро Шеф» / Micro Chef. CLI — `chef`, конфигурация — `chef.config.ts`, ранний загрузчик окружения — `chef.env.ts`. Все шесть пакетов используют `@micro-chef/*`, примеры — `@micro-chef-example/*`; публичные типы и функции переименованы в `ChefConfig`, `ResolvedChefConfig`, `ChefPlugin`, `ChefPreset`, `ChefError`, `createChefLogger`, `resolveChefConfig`. Plugin/extension ID используют `chef:*`, внутренние federation-имена — `chef_`, флаг типов — `CHEF_TYPES_DISABLED`. Старые имена не поддерживаются: это согласованное переименование до публикации.

Обновлены исходники, launcher, package manifests, workspace lockfile, Turbo, примеры, тесты, инструкции и проектные документы, включая имена файлов дизайна/плана и ссылки на них. Терминология прежних записей ниже также приведена к новому имени; результаты прежних проверок остаются историческими. Локальный каталог и URL Git remote этим изменением не переименовывались.

Frozen offline install прошёл с обновлением workspace-ссылок. Полный `TURBO_FORCE=true pnpm check` прошёл на macOS arm64: **21/21 задач без кеша**, format/lint/build/typecheck, **117 unit/compatibility/integration tests**, **10 Chromium scenarios**, установка и проверка **6 tarballs**. Установленный `chef` подтвердил новое имя в справке, сборку через `chef.config.ts`, выполнение `chef.env.ts`, `chef types` и публичные типы из `@micro-chef/*`. Windows CI не запускался.

Выполнены отдельный code-simplifier и финальный craftsmanship/diff review: изменения реализации ограничены согласованным переименованием, дополнительные assertions проверяют имя CLI. Поиск по файлам репозитория не нашёл старых имён; ссылки на переименованные документы проверены. Коммит, push и публикация не выполнялись.

## Типы микрофронтов

Добавлены автоматические типы при dev/build и команда `chef types` без сборщика/сервера. Официальный DTS API MF 2.9.4 генерирует архив exposes в output.dir и получает remotes в @mf-types. Для относительных entry пользователь выбрал `federation.typesOrigin`; runtime URL не меняется. CLI проверяет origin без вывода входных значений. TypeScript устанавливается в проекте, для генерации exposes требуется tsconfig.json.

`CHEF_TYPES_DISABLED=1|true` отключает автоматическую генерацию и скачивание; явная `chef types` выполняется независимо от флага. Переменная проходит через Turbo dev/app build. Preview/help типов не создают. Ошибки скачивания дают предупреждение при dev/build и код 1 у отдельной команды. Проверяются результаты каждого архива: upstream consumeTypes сам по себе может скрыть ошибки. Потребитель обновляет типы при запуске или вручную; постоянный MF websocket broker отключён. Типизация прямых imports подключается через paths; расширение loadRemote API не добавляется.

Проверены реальные архивы и manifest, scoped imports компилятором TypeScript 7 (корректный аргумент принимается, неверный отклоняется), автоматическое скачивание при build, получение через origin, env из .env, отсутствие запросов при отключении, ручной запуск поверх флага, dev-выдача архива, --root вне cwd с пробелами, ошибки недоступного remote и сохранение существующего output без JS/manifest при chef types. Примеры получили tsconfig и scripts types; минимальный ручной контракт host сохранён для проверки чистого checkout. Выполнены code-simplifier и финальный craftsmanship review: общее разрешение entry, ленивые импорты, скачивание в hook компилятора с api.logger и сохранением logLevel, без новых контрактов Core.

Полный `TURBO_FORCE=true pnpm check` прошёл на macOS arm64: 21/21 задач без кеша, format/lint/build/typecheck, 117 unit/compatibility/integration tests, 10 Chromium scenarios, установка и проверка 6 tarballs. Packaging smoke дополнительно подтвердил chef types установленным CLI вне workspace. Заключительный полный прогон после этого расширения также прошёл: 21/21 задач без кеша. Windows CI не запускался. Коммит и push не выполнялись.

## Метки статуса без локализации

По уточнению пользователя метки уровней заменены на INFO, SUCCESS, WARN, ERROR, DEBUG. Короткие префиксы, русский текст сообщений, фильтрация, цвета и потоки сохранены. Обновлены существующие проверки, README, LOGGING.md и правило пользовательского вывода в AGENTS.md. Проведены упрощение и итоговый review diff; изменение реализации ограничено пятью строковыми метками.

Format/lint, build/typecheck, 110 unit/compatibility/integration tests, 10 Chromium scenarios и проверка 6 tarballs прошли на macOS arm64. Первый `pnpm check` прервался на конфликте порта 31987: его одновременно используют tests/browser/elysia.test.ts и tests/integration/elysia.test.ts. Затем 20/20 задач без browser прошли (17 из кеша), после них отдельно прошла браузерная группа. Полный набор проверен последовательно; конфликт параллельного `pnpm check` остаётся отдельной задачей. Windows CI не запускался; коммит и push не выполнялись.

## Короткие префиксы логов

По уточнению пользователя сокращены только префиксы: `ИНФО @admin/host › сообщение`. Обычный вывод сохраняет первую заданную область (имя приложения), без повторяющихся micro-chef и дочерних Rsbuild/Rspack. `--debug` сохраняет полную цепочку источников. Корневые сообщения CLI выводятся с уровнем без области, standalone — с Elysia. Состав событий, таблицы файлов, диагностика, потоки, цвета и logLevel не менялись. README и LOGGING.md обновлены.

Выполнены отдельный code-simplifier, финальный craftsmanship review и diff относительно состояния до задачи. Полный `pnpm check` прошёл на macOS arm64: **21/21 задач без кеша**, format/lint/build/typecheck, **110 unit/compatibility/integration tests**, **10 Chromium scenarios**, проверка **6 tarballs**. Существующие проверки уточнены для компактного префикса, полного debug-контекста и корневой ошибки; реальная сборка проверяет сохранение таблицы и compiler diagnostics. В этой сессии Bun 1.4.5 запущен через pnpm dlx, pnpm сообщает 12.16.1. Windows CI не запускался. Коммит и push не выполнялись; прежние изменения сохранены.

## Удалённые env через chef.env.ts

Реализован утверждённый контракт: необязательный chef.env.ts в root экспортирует async EnvLoader({ mode, command, root, signal }) с результатом Record<string, string>. Типы EnvLoader/EnvLoaderContext экспортируются CLI. Локальные env доступны при импорте загрузчика, его результат перекрывает shell и файлы до импорта chef.config.ts. В браузер автоматически публикуются только PUBLIC_*. Пустые и содержащие доллар строки передаются буквально. Загрузчик и его результаты не встраиваются в standalone: runtime env передаётся при запуске.

CLI проверяет весь результат до применения, скрывает исходные ошибки даже с debug, передаёт AbortSignal и не применяет отменённый результат. Повреждённая ссылка загрузчика вызывает ошибку. Глобальные help/version обходят загрузчик, проектная справка исполняет его. Единый владелец env сохраняет исходные и последние применённые значения и восстанавливает их после cleanup; отличающиеся изменения команды сохраняются. Windows-ключи учитываются без различия регистра.

Новые тесты воспроизвели отсутствие удалённых env до реализации. Проверены реальный локальный HTTP-запрос, mode/root/command/signal, импорт конфига, shell override, dev/preview, отсутствие секретов в клиентском/серверном JS, ошибки, отмена и восстановление env. Выполнены code-simplifier, финальный craftsmanship review и независимое ревью. Выявленные ревью утечка ошибки getter и игнорирование повреждённой ссылки исправлены с RED→GREEN тестами. Сценарий изменения командой remote → local также воспроизведён и исправлен общим владельцем env.

Итоговый TURBO_FORCE=true pnpm check прошёл на macOS arm64: **21/21 задач без кеша**, format/lint/build/typecheck, **110 unit/compatibility/integration tests**, **10 Chromium scenarios**, установка/сборка/декларации **6 tarballs**, включая chef.env.ts. Сохраняется предупреждение tsdown о deprecated генераторе tsgo для TypeScript 7.0. Windows CI не запускался. Коммит и push не выполнялись.

## Env до загрузки конфигурации

По запросу пользователя CLI загружает env из root проекта до импорта `chef.config.ts` для всех проектных команд, включая dev/build/preview, проектную справку и команды плагинов. Значения доступны конфигу, его импортам и серверным обработчикам через `process.env`. Приоритет сохранён: окружение процесса (включая пустые значения) → `.env.<mode>.local` → `.env.<mode>` → `.env.local` → `.env`. Парсинг и подстановки выполняют dotenv 16.6.1 и dotenv-expand 12.0.3. Глобальные help/version env не читают и сборщик не загружают. Отсутствующие файлы пропускаются; ошибки чтения явные и не оставляют частично загруженное окружение.

Rsbuild больше не читает env-файлы: он публикует только `PUBLIC_*` из подготовленного окружения. CLI освобождает добавленные значения после завершения команды и её cleanup, сохраняя исходные и изменённые командой переменные. Preview получает актуальный env своего запуска. Standalone `bun --no-env-file dist/server/index.js` по-прежнему получает окружение процесса при запуске; env-файлы и build-time секреты в поставку не включаются. README, серверная документация и основной дизайн обновлены.

Три новые интеграционные проверки воспроизвели отсутствие env до изменения, затем прошли. Проверены импорт конфига и async factory, `--root` с отдельным `--config`, кастомный mode, приоритеты, подстановки, пустые shell-значения, HTTP-обработчики dev/preview, отсутствие секретного значения в клиентских JS и серверном bundle, cleanup и ошибка чтения. Выполнены отдельный code-simplifier, финальный craftsmanship review и diff относительно состояния до задачи.

`TURBO_FORCE=true pnpm check` прошёл на macOS arm64: **21/21 задач без кеша**, format/lint/build/typecheck, **102 unit/compatibility/integration tests**, **10 Chromium scenarios**, проверка **6 tarballs**. Сохраняется предупреждение tsdown о deprecated генераторе tsgo для TypeScript 7.0. Windows CI не запускался. Коммит и push не выполнялись.

## Zod для backend-конфига и cli-table3 для сводки файлов

Общая `backendsSchema` на Zod 4.6.7 находится в `@micro-chef/server`. CLI включает её напрямую в `ChefConfig`, standalone использует `normalizeBackends` с той же схемой. Удалены дублирующая проверка формы в CLI и преобразование исключения обратно в Zod issue. Сохранены ограничения URL/путей, запрет лишних полей и дубликатов после нормализации, пустой массив по умолчанию. Ошибки содержат точные пути полей и русские причины без входных значений или адресов backend. Core новых зависимостей не получил.

Сводка файлов использует cli-table3 0.6.5: компактная таблица без рамок и собственных цветов, размеры выровнены вправо, длинные имена обрезаются до 80 экранных колонок с многоточием. Для расчёта ширины используется `Bun.stringWidth`. Logger, logLevel, русские подписи и итоговый размер сохранены. Зависимости и pnpm-lock.yaml обновлены без изменения release-age политики.

Новые тесты сначала воспроизвели потерю путей ошибок и неверное выравнивание Unicode/длинных имён. Выполнены отдельный code-simplifier, финальный craftsmanship review и проверка diff относительно существовавших изменений. После исправления замечания lint к тестовому regex `TURBO_FORCE=true pnpm check` прошёл на macOS arm64: **21/21 задач без кеша**, format/lint/build/typecheck, **97 unit/compatibility/integration tests**, **10 Chromium scenarios**, установка/сборка/декларации **6 tarballs**. Подтверждены HTTP-прокси в dev/preview/перенесённом standalone, безопасные ошибки, вывод таблицы и silent logLevel. Windows CI не запускался. Прежние предупреждения tsdown/TypeScript и optional WASM peers сохраняются. Коммит и push не выполнялись.

## Читаемость исходников и сборка через tsdown

По запросу пользователя добавлены пустые строки между самостоятельными декларациями и логическими этапами функций в пакетах, тестах и примерах. Относительные импорты исходников и launcher больше не содержат `.js`. Файловые URL готовых артефактов и package exports сохраняют расширения. Сравнение с состоянием до этой задачи подтвердило, что изменения исходников ограничены пробелами/переносами, импортами и нормализацией trailing commas форматтером; существующие изменения пресетов и серверных плагинов сохранены.

Все шесть пакетов собираются **tsdown 0.23.7**: ESM и декларации типов, общий `tsdown.config.ts`, явные entry points в package scripts. Зависимости остаются внешними, динамические imports — ленивыми. Общий конфиг входит в cache key Turborepo и проверку типов. Старые `tsconfig.build.json` удалены; `tsc --noEmit` остаётся отдельной проверкой. Сборка микрофронтендов через Rsbuild и standalone-сервера через Bun.build сохраняет прежнее поведение CLI.

Выполнены отдельный code-simplifier, финальный craftsmanship review и проверка diff. `TURBO_FORCE=true pnpm check` прошёл на macOS arm64: **21/21 задач без кеша**, format/lint/build/typecheck, **95 unit/compatibility/integration tests**, **10 Chromium scenarios**, установка/сборка/декларации **6 tarballs**. Подтверждены lazy imports, CLI launcher, HMR/React Fast Refresh, MF, basePath, прокси и перенос standalone-артефакта без исходников/node_modules. Windows CI не запускался.

tsdown успешно генерирует декларации с закреплённым TypeScript 7.0.2, но upstream предупреждает об устаревании этого генератора в пользу TypeScript 7.1+. Версия tsdown закреплена; обновление TypeScript не входит в эту задачу. Прежние два peer warning optional WASM graph остаются. Коммит и push не выполнялись.

## Выбор пресета через chef.config.ts

По уточнению пользователя `serverPlugin` удалён из публичных типов, схемы и композиции; старый ключ теперь вызывает ошибку. Добавлен `preset?: ChefPreset`, где `ChefPreset = readonly ChefPlugin[]`. Явный массив полностью заменяет стандартный набор, включая пустой `preset: []`; без поля создаётся стандартный Rsbuild/Elysia/MF с учётом federation:false. `plugins` дополняет выбранный набор. Все экземпляры проходят один граф зависимостей/конфликтов; сервер определяется зарегистрированным провайдером.

CLI экспортирует `ChefPreset` и `createDefaultPreset()`. `createRsbuildPlugin()` больше не требует внутреннего Registry или разделяемого mutable overrides. Core предоставляет ограниченный ExtensionExecutor: api.extensions.apply разрешён после завершения setup; handlers получают командные options при запуске. Пользовательские Rsbuild configure/contributor contexts не раскрывают executor и внутренние overrides. Preset/plugins не замораживают экземпляры и удаляются из явной серверной AST-проекции вместе с build-only bindings.

Проверены default/custom/empty, дополнение plugins, общий graph/requires/дубликаты, отсутствие стандартных команд при замене, lazy help и выполнение пользовательских команд. Реальный Rsbuild/Elysia через пользовательский preset и дополнительный plugins сохраняет API dev/preview, --port/--host/--out-dir (включая пробелы в output path), отказ при попытке изменить явный CLI port и server bundle. Packaging smoke теперь строит проект с явным createDefaultPreset и проверяет публичный ChefPreset вне workspace.

Выполнены отдельный code-simplifier и финальный craftsmanship/diff review; убрано разделяемое состояние overrides между setup и execution. Независимое ревью существенных замечаний не выявило. Финальный `TURBO_FORCE=true pnpm check` на macOS arm64 прошёл: 21/21 задач без кеша, format/lint/build/typecheck, 95 unit/compatibility/integration tests, 10 Chromium scenarios и 6 tarballs. Windows CI не запускался. Существующий diff сохранён; коммит и push не выполнялись.

Документация: [пресеты](../README.md#пресеты), [серверный контракт](SERVER.md#серверный-chef-плагин), [дизайн](superpowers/specs/2026-12-01-preset-selection-design.md).

## Elysia как настоящий Chef-плагин

По запросу пользователя выделен `@micro-chef/server` — шестой пакет с ServerProvider, ServerHandle, DevelopmentBridge, общими настройками и BackendProxy/normalizeBackends. Core не получил HTTP-зависимостей. Rsbuild больше не импортирует Elysia и не имеет её в package.json: build/dev/preview обращаются к выбранному провайдеру. `createElysiaPlugin()` реализует ChefPlugin и регистрирует провайдер через setup с ленивыми handlers. Формат production-артефакта и preview-запуск принадлежат Elysia.

Сервер определяется составом плагинов. По последующему уточнению пользователя `serverPlugin` удалён: `preset` заменяет стандартный набор, `plugins` дополняет его. Экземпляры проходят общий граф, не попадают в замороженный resolved config и удаляются из явной standalone-проекции. Отсутствие и несколько провайдеров — явные ошибки. Сторонний сервер проверен с реальным Rsbuild: получает build/dev/preview, итоговый host/port, каталог вывода, mode, backends и middleware; cleanup вызывается после остановки.

Выполнены отдельный code-simplifier и финальный craftsmanship/diff review. Убраны промежуточный серверный wrapper и лишний внутренний forwarding-модуль. Независимое ревью выявило два дефекта новой реализации: callback в фабрике действовал только в dev, а preview потерял abort-check после импорта. Оба исправлены с падающими и затем проходящими regression tests: `server.configure` остаётся единым источником, фабрика не принимает отдельный callback; preview получает сигнал и проверяет его до запуска артефакта. Повторное ревью существенных замечаний не выявило.

Финальная проверка на macOS arm64: frozen offline install прошёл; после очистки dist всех шести пакетов `TURBO_FORCE=true pnpm check` выполнил 21/21 задач без кеша — формат, lint, сборку, typecheck, 89 unit/compatibility/integration tests, 10 Chromium scenarios и установку/сборку/публичные декларации шести tarballs. Подтверждены lazy imports, cleanup, строгие порты, Elysia API в dev/preview, переносимый standalone с runtime env, MF, basePath, HTTP-прокси и HMR/React Fast Refresh. Windows CI не запускался. Существовавшие до задачи изменения сохранены; коммит и push не выполнялись.

Контракт и пример замены: [SERVER.md](SERVER.md#серверный-chef-плагин). Дизайн: [server-plugin-design](superpowers/specs/2026-12-01-server-plugin-design.md).

## Ревью качества и упрощение реализации

Проверены исходники пяти пакетов, launcher, схема конфигурации, серверный lifecycle, защита output, MF-инварианты и упаковка. Публичные контракты, зависимости, пользовательские сообщения и границы пакетов сохранены.

- CLI явно отделяет setup плагинов от выполнения команды. Options извлекаются по уже установленным Chef-ключам без повторного поиска в Commander; literal `no-*`, required и defaults сохраняют прежнюю семантику.
- Граф хранит плагин вместе с его зависимостями. При сортировке выбирается первый доступный узел; убраны отдельный индекс зависимостей, повторные преобразования Set в массивы и проверки уже установленных внутренних инвариантов. Порядок и диагностика циклов сохранены.
- Встроенные команды описаны явными записями с ленивыми literal imports. TypeScript проверяет контекст handler без `as BuildContext`. Одноразовый диспетчер `commands/serve.ts` удалён; lifecycle dev находится в самой команде.
- AST-проекция серверного конфига разделена на удаление build-настроек, очистку связанных bindings и очистку импортов внутри одного модуля. Непрозрачная ветка по-прежнему возвращает исходный текст целиком; серверные замыкания и сторонние side effects сохраняются.
- Уровни логирования описаны таблицами; удалены недостижимые повторные преобразования сообщений и повторная настройка инфраструктурной консоли. HMR разбирает URL один раз.
- Выполнены отдельный проход code-simplifier и финальное ревью diff. Явное сохранение основной ошибки сессии оставлено: оно различает успех и falsy rejection и не требует `throw` в `finally`. Проверки конфигурации на разных границах также сохранены.

Добавлены пять тестов: смешанные зависимости и диагностика циклов, falsy rejection, ошибка только при cleanup, алиас defineConfig с условной factory, откат частичной AST-проекции. Полный `pnpm check` с `TURBO_FORCE=true` прошёл на macOS arm64, в том числе повторно после очистки dist всех пяти пакетов: 18/18 задач без кеша, 77 unit/compatibility/integration tests, 10 Chromium scenarios, format/lint/typecheck, сборка и проверка пяти tarballs. Устаревший serve больше не попадает в dist. Windows CI не запускался. Коммит и push не выполнялись.

## Реализовано

MVP: конфигурация объектом или async factory, plugin graph, регистрация команд и aliases, lifecycle hooks, cleanup, lazy backend, build/dev/preview на Rsbuild, Module Federation 2 с manifest. Есть host/remote примеры, сторонняя команда, CI и установка tarballs в отдельный проект.

После исходного MVP выполнен рефакторинг по запросу пользователя:

- Четыре пакета: `@micro-chef/core`, `@micro-chef/cli`, `@micro-chef/plugin-rsbuild`, `@micro-chef/plugin-module-federation`. Facade объединён с CLI; executable по-прежнему `chef`.
- Zod проверяет конфигурацию и вложенные параметры shared. Сообщения содержат пути ошибок, без дампа значений.
- Commander разбирает globals/options и создаёт справку. Chef сохраняет собственные контракты команд, точные имена options, запрет повторов и ленивую загрузку handlers.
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

Добавлен createChefLogger на Consola с русскими уровнями, областями сообщений, раздельными stdout/stderr и отключением ANSI вне TTY. Русифицированы собственные ошибки, справка Commander и ошибки Zod. Rsbuild подключён через customLogger, infrastructure console Rspack — отдельным адаптером. Свои сводки файлов и URL проходят тот же уровень фильтрации, что нативные логи. Code frames и исходная диагностика не переписываются.

Полный pnpm check прошёл: 50 unit/integration, 2 Chromium tests, типы, форматирование, lint и четыре tarballs. Отдельно проверены ошибка компиляции с сохранением строки исходника, неизвестные CLI options, пустой вывод при logLevel=silent и русские URL предпросмотра. Независимое ревью выявило и помогло исправить переписывание литерала «10s» в code frame и обход logLevel в сводках.

Подробнее: [LOGGING.md](LOGGING.md). Windows остаётся целевой платформой с CI; локально эта работа проверена на macOS.

## Scoped federation

Добавлены обязательные `app.scope`/`app.name`, публичная идентичность `@scope/name` и remotes-массив строк либо `{ name, entry }`. По умолчанию manifest запрашивается с `/scope-name/mf-manifest.json` на текущем origin; явный entry принимает root-relative путь или HTTP(S) URL к `.json`. Дубликаты имён и неверные entry отклоняются. Внутренние MF container names кодируются без коллизий; scoped aliases сохраняются в импортах.

Изначальный default `/scope/name/` заменён по запросу пользователя на корень: `basePath: ""`. Нужный префикс задаётся явно верхнеуровневым `basePath`, без обязательного завершающего слеша. `dev.assetPrefix`/`output.assetPrefix` по умолчанию auto: это сохраняет origin manifest для чанков и работу через общий proxy. Production routing обеспечивает внешний сервер. Сквозной remote HMR/WebSocket через proxy не входит в проверенные гарантии.

Мигрированы examples, fixtures, tarball consumer и документация. Независимое ревью обнаружило принятие manifest URL без .json; добавлена явная валидация и регрессионный тест. Заключительный `pnpm check` прошёл после исправления ревью: формат, lint, сборка, typecheck, 54 unit/compatibility/integration tests, 4 Chromium scenarios и установка/сборка/декларации четырёх tarballs. Browser scenarios проверяют абсолютный remote entry и единый origin с нестандартным путём, включая одинаковое имя в разных scope, в dev и production preview. Локальная платформа — macOS arm64; Windows CI в этой сессии не запускался.

## Elysia: dev и production из общего конфига

Добавлен `@micro-chef/plugin-elysia` (Elysia 1.4.32, ts-morph 28.0.0). `server.configure(app, context)` в chef.config.ts расширяет Elysia синхронно/асинхронно; пользовательский server.ts не требуется. Dev обслуживает запросы и HMR через Elysia с внутренним loopback-мостом к Rsbuild middleware. Build выпускает frontend и `dist/server/index.js`; preview запускает готовый результат без создания Rsbuild. Самостоятельный запуск — `bun --no-env-file dist/server/index.js`.

Серверный bundle сохраняет замыкания и runtime env. AST-проекция отделяет build-only секции и локальные bindings; непрозрачные factories сохраняются целиком. Если после проекции в серверный граф попадает Rsbuild/Rspack, сборка завершается ошибкой. Runtime host/port учитываются до явных overrides. Статика ограничена списком frontend-файлов: серверный код, скрытые и добавленные после сборки файлы не раздаются. Каталог server не может быть symlink/junction.

Финальный `pnpm check` прошёл на macOS arm64: Bun format, Biome lint, сборка пяти пакетов, typecheck, 61 unit/compatibility/integration tests, 5 Chromium scenarios и установка/сборка/декларации пяти tarballs. Отдельно проверены HMR без перезагрузки документа, перенос dist без исходников/node_modules, runtime env/port, async configure и factory с локальными build-only импортами. Независимое ревью выявило и помогло исправить включение сборщика в production, игнорирование runtime-порта и обработку локальных bindings factory; исходные repro подтверждены исправленными.

Позднее добавлены декларативные HTTP-прокси `backends`, см. раздел ниже. Расширенные CORS-политики задаются Elysia-плагинами; автоматически сохраняются статические headers и строковый allowlist Rsbuild. Нативные addons/вычисляемые импорты и дополнительные файлы требуют проверки поставки. HTTPS через внешний proxy; сквозной remote HMR и multi-project orchestration не заявляются. Windows требует CI и остаётся неподтверждённым. Коммит и push этой работы не выполнялись; исходные незакоммиченные изменения сохранены.

Публичный контракт и ограничения: [SERVER.md](SERVER.md).

## React

Frozen install проходит; независимое ревью существенных замечаний не выявило.

React поддерживается стандартным backend Micro Chef автоматически. По уточнению пользователя @rsbuild/plugin-react 2.1.1 перенесён внутрь @micro-chef/plugin-rsbuild как runtime dependency и лениво подключается при build/dev. Ручная регистрация и прямая dependency плагина удалены из host/remote. Core не менялся; help/version и сторонние команды сохраняют ленивую загрузку backend. React/React DOM 19.3.1 остаются runtime-зависимостями приложения; federation.shared задаётся явно.

Host/remote используют async bootstrap и TSX. Host через lazy/Suspense рендерит exposed Counter с useState; remote работает отдельно. Декларация remote написана вручную; генерация federation-типов не включалась. Примеры входят в workspace typecheck.

Проверено на macOS arm64: unit-тест встроенного React сначала падал, после изменения проходит. Полный pnpm check прошёл: формат, lint, сборка пяти пакетов, typecheck, 62 unit/compatibility/integration tests, 6 Chromium scenarios и пять tarballs. React dev/build/preview и локальный Fast Refresh через Elysia проходят без пользовательского pluginReact. Состояние при Fast Refresh сохраняется. Package smoke собирает TSX consumer с react/react-dom и без прямой зависимости от @rsbuild/plugin-react. Старый тест защиты MF обновлён: плагин определяется по имени, а не позиции в массиве.

Сквозной remote HMR, SSR и Windows-прогон не заявляются. Инструкция — README и examples/README.md. Коммит и push этой корректировки не выполнялись.

## Корневой basePath и HTML assets

По запросу пользователя приложение по умолчанию размещается в корне: верхнеуровневый basePath имеет значение "". Префикс задаётся явно, например basePath: "/demo/shell", и не выводится из app.scope/name. Входной trailing slash нормализуется; URL точного mount и вложенные SPA-маршруты доступны без принудительного редиректа со слешем. Примеры host/remote используют корень разных origin. Соглашение remotes по имени /scope-name/mf-manifest.json сохранено: для него remote явно задаёт basePath; для remote в корне указывается полный entry.

Причина исходных JS 404: auto assetPrefix оставлял в HTML относительные пути, которые браузер вычислял от URL страницы. CLI задаёт отдельный HTML publicPath от итогового server.base, сохраняя auto для runtime чанков и origin federation. Явные CDN assetPrefix и пользовательский HTML publicPath сохраняются. Production static проверяет границу префикса, обслуживает mount без slash и SPA-навигацию с вложенным trailing slash.

Проверено на macOS arm64: регрессионные config/root browser tests падали до исправления. Новый browser набор проверяет root и /demo/shell в dev/preview, отсутствие изменения URL, JS/CSS/dynamic import, соседний префикс и production 404 для missing JS. Существующие cross-origin и same-origin federation и React Fast Refresh проходят. Дополнительная интеграция проверяет native server.base, CDN и HTML override реальной сборкой. Windows CI не запускался. Сквозной remote HMR не заявляется.

Заключительный pnpm check прошёл: 18/18 задач, 64 unit/compatibility/integration tests, 10 Chromium scenarios, format/lint/typecheck, сборка и проверка пяти tarballs. Коммит и push этой работы не выполнялись.

## Backend-прокси

Добавлено верхнеуровневое `backends: [{ from, to }]` с общей реализацией HTTP-прокси в Elysia для dev, preview и самостоятельного production. Префикс from заменяется путём из to, query сохраняется, выбирается самый длинный префикс по границе сегмента. Пути независимы от basePath, пользовательские маршруты имеют приоритет. CLI строго валидирует и нормализует конфиг, standalone повторно проверяет runtime backends. Тип BackendProxy экспортируется CLI и серверным пакетом; Core не менялся.

Передаются сырые тела запросов и ответов, включая сжатые данные, cookies и статусы. Hop-by-hop headers удаляются, redirect не выполняется и не переписывается. Недоступный upstream даёт 502, таймаут — 504 до начала ответа. В исходной реализации WebSocket возвращал 501; расширение 2026-12-02 добавило WebSocket relay, см. раздел выше. HMR сохраняется отдельно. Подробнее: [SERVER.md](SERVER.md#backend-прокси).

Проверено на macOS arm64: failing config/proxy tests до реализации; реальные dev/preview и перенесённый standalone без исходников с runtime URL из env; приоритет API, boundary paths, raw POST, cookies, redirect, 404, gzip и недоступный upstream. Независимое ревью выявило лишний slash при точном префиксе и потерю Content-Encoding неизвестного кодирования. Оба исправлены с воспроизведёнными RED→GREEN тестами; прокси сохраняет исходные representation bytes и headers через Bun fetch decompress:false.

Заключительный pnpm check после исправлений прошёл: 18/18 задач, 72 unit/compatibility/integration tests, 10 Chromium scenarios, format/lint/typecheck, сборка и проверка пяти tarballs. Windows CI не запускался. Коммит и push не выполнялись.
