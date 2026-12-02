# Реализация chef.server.config.ts

> Исполнение: superpowers:executing-plans, текущая feature-ветка; без commit/push.

**Goal:** единый серверный модуль для dev/production вместо AST-проекции.
**Architecture:** CLI подготавливает данные, серверный backend загружает отдельный
модуль в dev и собирает его со снимком данных в production. Core не меняется.
**Tech Stack:** TypeScript, Bun, Zod, Elysia; удалить ts-morph из серверного пакета.
**Spec:** ../specs/2026-12-02-server-config-module-design.md

## Контракт и ограничения

Опциональный chef.server.config.ts находится в root независимо от --config/cwd.
Default export — объект с configure(app, context), синхронным или async.
defineServerConfig из @micro-chef/cli/server — отдельный runtime-safe entrypoint.
server.options/context.options — JSON-объект, заменяется целиком при композиции.
Inline server.configure удаляется с понятной ошибкой миграции.
Build не исполняет серверный модуль; standalone не импортирует chef.config.ts.
Host/port/backends/options фиксируются при build; runtime env доступен обработчикам.
Help/сторонние команды не импортируют серверный модуль. Перезапуск server config
при изменении в работающем dev не добавляется. Windows-friendly пути/file URL.

## Review Focus

- Отсутствующий файл допустим; битая ссылка/невалидный export/ошибка импорта — ошибка.
- JSON round-trip не теряет значения; цикл/undefined/function/BigInt отклоняются.
- Перенос dist без исходников сохраняет импорты, замыкания и снимок options.
- Сборка не исполняет configure или top-level server side effects.
- CLI help и preview не загружают текущий серверный модуль.

## Этапы

- [x] RED→GREEN: schema/options, серверный модуль и lifecycle, реальный
      dev/build/preview/standalone и ленивость загрузки.
- [x] Заменить AST-проекцию обычной сборкой модуля; мигрировать примеры,
      интеграции и tarball API; удалить ts-morph и ненужные файлы/зависимости.
- [x] Code-simplifier, craftsmanship, независимое ревью и регрессии.
- [x] Документы/STATUS, pnpm check, финальный diff.

Проверки: targeted bun tests после RED→GREEN; затем pnpm check — format, lint,
build, types, unit/integration, Chromium и tarballs. Отмечать успех только
после фактического прогона; Windows без CI не считать проверенной.

## Проверки и решения ревью

- Реализован общий контракт модуля; targeted 60 unit и 14 integration прошли.
- Первый полный pnpm check: 21/21 задач, 132 tests, 10 Chromium, 6 tarballs.
- Ревью: undefined-export принят только при отсутствии файла — исправлено
  обязательной runtime-валидацией и встроенным пустым configure без файла.
- Ревью: прямой/symlink импорт активного --config запрещён по realpath;
  отдельные регрессионные тесты воспроизвели проблему до исправления.
- Ревью: `__proto__`, -0 и Symbol не должны теряться в снимке — явно отклоняются
  до Zod-проекции; metadata встраивается как JSON.parse, не JS-литерал.
  Прямой buildProduction использует ту же проверку options.
- Ревью: symbol в schema path теперь форматируется через String; JSON-контракт
  отклоняет символьные ключи с диагностикой server.options.
- Обработка immutable options проверена RED→GREEN в dev/preview/standalone.
- Завершающий полный TURBO_FORCE=true pnpm check: 21/21 задач, 135 tests,
  10 Chromium scenarios и 6 tarballs, все прошли на macOS arm64. Windows CI не запускался.
- Финальные code-simplifier/craftsmanship и diff review завершены; commit/push не выполнялись.
