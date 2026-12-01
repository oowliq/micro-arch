# Состояние Micro Arch

Обновлено: 2026-12-01.

## Реализовано

Ветка `feat/mvp`, базовая ветка `master`. Monorepo из пяти пакетов: core, cli, rsbuild, federation, пользовательский facade micro-arch.

Работают arch.config.ts (объект/async factory), runtime-валидация, plugin graph, команды/aliases/options, lifecycle hooks, cleanup, lazy backend, build/dev/preview, MF2 manifest, пользовательская команда. Добавлены host/remote примеры, CI и проверка tarballs вне workspace.

Исходный дизайн утверждён пользователем. Реализация проходит итоговое независимое ревью; его замечания будут учтены перед завершением.

## Фактические проверки

Локально macOS arm64, Bun 1.4.5, pnpm 12.25.1, TypeScript 7.0.2, Rsbuild 2.3.7, MF Rsbuild plugin 2.9.5:

- Сборка JS/declarations всех пяти пакетов и typecheck проходят.
- 26 unit/compatibility/integration tests проходят: CLI, config, plugins, lifecycle, env, CORS, native hooks, build/server, SIGINT/SIGTERM и bounded shutdown.
- Chromium: host загружает remote через manifest/chunks в dev и production preview; 2 browser tests проходят.
- Package smoke: пять tarballs установлены в чистый проект вне workspace; bin, build, custom env mode и type inference проходят.
- Prettier check проходит.

## Уточнения при реализации

- Bun предварительно загружает .env, поэтому bin использует `bun --no-env-file`. При прямом запуске JS передавайте этот флаг сами.
- MF-плагин при cors=false сам включал wildcard. Базовый config использует `cors: { origin: [] }`; пример remote явно разрешает origin host.
- Нативные hooks проверяются после initConfigs, до открытия портов/компиляции; явные CLI overrides не обходятся отложенными настройками.
- output.dir ограничен подкаталогом root, чтобы штатная очистка сборки не затрагивала корень проекта.
- Plugin instances не замораживаются вместе с resolved config.
- Рабочее окружение изначально не содержало Bun/pnpm: для этой сессии инструменты установлены в `/tmp/micro-arch-tools/node_modules/.bin`. Это временный путь, не зависимость проекта. Для новой сессии нужны обычные Bun/pnpm в PATH.

## Ограничения

- GitHub CI настроен для Ubuntu/macOS, удалённо ещё не запускался. Локально проверена только macOS arm64.
- Windows и Node.js runtime CLI не поддерживаются в MVP.
- Два upstream peer warning: optional WASM graph использует @emnapi/core/runtime 2.0.0-beta.4, а @napi-rs/wasm-runtime 1.2.7 объявляет более узкий диапазон. Native macOS arm64 работает; WASM fallback не проверялся.
- Пакеты не опубликованы; npm scope availability не проверена. Remote не настроен, push не выполнялся.
- SSR, деплой, multi-project orchestration, сквозной remote HMR и federation type generation не входят в MVP.

## Следующий шаг

Завершить итоговое ревью и связанные regression fixes. После этого проверить полный `pnpm check`, обновить этот файл и зафиксировать итоговый коммит.
