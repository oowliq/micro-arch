# Переработка инфраструктуры Micro Arch

Дата: 2026-12-01. Основание: пользователь попросил читаемый код, зрелые библиотеки, Turborepo и понятные имена пакетов. Размер зависимостей CLI не является ограничением.

## Целевая структура

- `@micro-arch/core` — контракты плагинов, граф, регистрация и lifecycle. Отдельные модули для каждой ответственности.
- `@micro-arch/cli` — executable `arch`, публичный defineConfig, Zod-схемы, Commander-приложение и стандартный пресет. Прежний промежуточный пакет micro-arch объединяется с CLI.
- `@micro-arch/plugin-rsbuild` — три сборочные команды, композиция Rsbuild, инварианты и безопасный output.
- `@micro-arch/plugin-module-federation` — MF2 contributor и его проверки.

Bun 1.4.5 предоставляет `bun fmt`, но установленный бинарник не предоставляет `bun lint`. Форматирование — Bun, lint — Biome без включённого форматтера. Prettier удаляется. TypeScript остаётся для выпуска .d.ts. Turborepo управляет графом сборки, unit/typecheck и dev; интеграционные процессы и browser smoke не кешируются.

## Правила реализации

Полные осмысленные имена, блоки у условий/циклов, функции с одной задачей, явные типы на границах. Комментарии объясняют причины и инварианты. Не заменять читаемость количеством абстракций. Ошибки Zod показывают поля и причины без дампа значений. Commander отвечает за токенизацию, options и help; Arch отвечает за обнаружение проектных команд и lifecycle.

## Этапы

- [x] Переименовать пакеты, объединить facade/CLI, подключить Turborepo, Bun fmt и Biome.
- [x] Заменить ручную валидацию Zod-схемами и вынести resolve/типы/ошибки по модулям.
- [x] Перевести bootstrap, parsing и help на Commander, сохранить lazy help и plugin commands.
- [x] Разделить core registry/lifecycle и Rsbuild pipeline на небольшие читаемые модули.
- [x] Обновить примеры, CI, packaging smoke и контекст. Проверить холодный/кешированный build, lint, types, unit/integration, Chromium, tarballs; провести отдельное итоговое ревью.

## Не меняем

Поведение build/dev/preview, формат arch.config.ts, явно заданный shared, строгие порты, ограничение output по реальным путям, защиту federation, cleanup и секретных env. Переименование import paths — намеренное изменение до публикации; в README будет таблица миграции.

## Карта исходников

- `packages/core/src/plugin-types.ts` — публичный контракт плагинов.
- `plugin-graph.ts` — проверка metadata и стабильный порядок зависимостей.
- `command-registry.ts` — проверка имён, aliases/options и атомарная регистрация.
- `registry.ts` — связывание команд, extension points и hooks; закрытие регистрации.
- `resources.ts` и `session.ts` — освобождение ресурсов и выполнение команд.
- `packages/cli/src/application/` — двухфазный bootstrap/command parsing, справка, запуск и сигналы.
- `packages/cli/src/configuration/` — публичные типы, Zod schema, диагностика и resolution.
- `packages/plugin-rsbuild/src/mapped-config.ts` — отображение ArchConfig в Rsbuild.
- `compose-config.ts` — contributors, configure и защита управляемых настроек.
- `backend.ts` — native validation и lifecycle сборщика/серверов.
- `packages/plugin-module-federation/src/plugin.ts` — ленивое подключение MF2.

## Итоги проверки

Полный `pnpm check` прошёл: 40 unit/integration и 2 Chromium tests, typecheck/lint/format, сборка четырёх пакетов и независимый consumer из tarballs. Отдельно проверены холодная сборка без dist и кеш Turbo.

Ревью выявило две регрессии, обе исправлены: Commander больше не смешивает literal `no-*` с отрицанием другого флага; Turbo передаёт `PUBLIC_*` в app dev/build. Вторая настройка ограничена публичными переменными; остальные нужные shell-переменные добавляются явно. Интеграции и app tasks не кешируются.

Последующее изменение: единый русскоязычный логгер и pin Rsbuild 2.3.6/MF 2.9.4 описаны в [LOGGING.md](LOGGING.md). Актуальные результаты проверок — в STATUS.md.

## Scoped federation

Последующее согласованное изменение заменяет прежний контракт конфигурации: обязательные `app.scope` и `app.name`, remotes-массив строк или `{ name, entry }`. URL по имени — `/scope/name/mf-manifest.json`. Собственный путь теперь задаётся `basePath` (по умолчанию `""`, корень); он не выводится из scope/name. `assetPrefix: auto` сохраняет origin remote, а HTML использует отдельный абсолютный путь assets от basePath. Это намеренный breaking change до публикации; прежний объект `alias: "name@url"` больше не принимается. Примеры и fixtures мигрированы. См. [дизайн](superpowers/specs/2026-12-01-scoped-federation-design.md).

## Elysia

Добавлен пятый пакет `@micro-arch/plugin-elysia`: серверный контракт, Elysia lifecycle, dev-мост, выделение server-конфига и production bundle. `server.configure` принадлежит серверному пакету, Zod-схема — CLI. Rsbuild остаётся владельцем build/dev команд и подключает сервер лениво. Preview запускает готовый entrypoint без создания сборщика. Подробности и ограничения — [SERVER.md](SERVER.md), принятый дизайн — [Elysia](superpowers/specs/2026-12-01-elysia-design.md).

## Встроенный React

По уточнению пользователя @rsbuild/plugin-react поставляется внутри @micro-arch/plugin-rsbuild и автоматически включается в базовую конфигурацию backend. Импорт ленивый, только при выполнении сборочной команды. Проекты не устанавливают и не регистрируют его вручную; react/react-dom остаются runtime-зависимостями приложения, shared задаётся явно.
