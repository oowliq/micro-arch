# Состояние Micro Arch

Обновлено: 2026-12-01.

## Реализовано

MVP завершён в локальной ветке `feat/mvp`, базовая ветка `master`. Monorepo: core, cli, rsbuild, federation, пользовательский facade micro-arch.

Работают arch.config.ts (объект/async factory), runtime-валидация, plugin graph, команды/aliases/options, lifecycle hooks, cleanup, lazy backend, build/dev/preview, MF2 manifest и пользовательская команда. Добавлены host/remote примеры, CI и проверка tarballs вне workspace.

Независимое ревью выполнено. Все замечания воспроизведены и исправлены, отложенных замечаний нет. Итоговый код зафиксирован в `02d4c00`, исходный фундамент — `dae126d`, интеграции и примеры — `7f69a21`.

## Фактические проверки

Локально: macOS arm64, Bun 1.4.5, pnpm 12.25.1, TypeScript 7.0.2, Rsbuild 2.3.7, MF Rsbuild plugin 2.9.5.

- `pnpm install --frozen-lockfile` проходит.
- Полный `pnpm check` проходит после исправлений ревью.
- Сборка JS/declarations пяти пакетов, typecheck и Prettier проходят.
- 33 unit/compatibility/integration tests проходят: CLI, config, plugins, lifecycle, env, CORS, native hooks, build/server, SIGINT/SIGTERM, bounded shutdown, symlink safety, typed handlers и собственные options плагинов.
- 2 Chromium tests проходят: host загружает remote через manifest/chunks в dev и production preview.
- Package smoke: пять tarballs установлены в чистый проект вне workspace; bin, build, custom env mode и type inference проходят.

## Уточнения реализации

- Bin использует `bun --no-env-file`, чтобы предварительная загрузка env самим Bun не нарушала custom mode. При прямом запуске JS передавайте флаг сами.
- Базовый CORS — `{ origin: [] }`: иначе upstream MF-плагин при cors=false добавляет wildcard. Remote явно разрешает origin host.
- Output проверяется по canonical paths, включая symlink и native overrides. Запрещены внешние каталоги, root и каталог, содержащий source entry.
- Native config проверяется после initConfigs и в post onBeforeCreateCompiler. Federation регистрирует обязательный plugin и native validator через `protectPlugin`; адаптер Rsbuild не импортирует MF.
- Публичные configure/contributor contexts не раскрывают registry. Plugin instances не замораживаются вместе с resolved config.
- Command options неизменяемы и не пересекаются с backend overrides. Generic CommandDefinition поддерживает отдельно экспортируемые typed handlers.
- Release-age pnpm — 1440 минут. Исключения только для текущих закреплённых версий начального графа зависимостей.
- Setup actions закреплены commit SHA и проверены по manifests; используют node24.
- В этой сессии Bun/pnpm установлены в `/tmp/micro-arch-tools/node_modules/.bin`. Это временный путь, не зависимость проекта. Для новой сессии нужны обычные Bun/pnpm в PATH.

## Ограничения

- GitHub CI настроен для Ubuntu/macOS, удалённо ещё не запускался. Локально проверена только macOS arm64.
- Windows и Node.js runtime CLI не поддерживаются в MVP.
- Два upstream peer warning: optional WASM graph использует @emnapi/core/runtime 2.0.0-beta.4, а @napi-rs/wasm-runtime 1.2.7 объявляет более узкий диапазон. Native macOS arm64 работает; WASM fallback не проверялся.
- Пакеты не опубликованы; npm scope availability не проверена. Remote не настроен, push не выполнялся.
- SSR, деплой, multi-project orchestration, сквозной remote HMR и federation type generation не входят в MVP.

## Следующий шаг

Можно запускать примеры по README. Следующие продуктовые задачи — по запросу пользователя. Автоматически публиковать, push или сливать ветку не нужно. Перед публикацией проверить доступность имён пакетов и выполнить удалённый CI.

Принятые при реализации решения сохранены в [IMPLEMENTATION.md](IMPLEMENTATION.md).
