# План chef.server.ts

> Исполнение: superpowers:executing-plans, последовательно в текущей сессии.

**Цель:** полноценное расширение корневого Elysia, отдельные routes и nullable headers.
**Спецификация:** [дизайн](../specs/2026-12-04-server-module-design.md).
**Стек:** существующие Bun/Elysia/Zod/TypeScript, без новых зависимостей.

Работа продолжается поверх согласованных незакоммиченных headers. Посторонние
изменения summary/logging/assets не перезаписываются. Core не меняется.

## Задачи

1. Новый runtime-модуль и композиция.
   - [x] RED: файл chef.server.ts, валидация setup/routes, root/local hooks,
         prefix, async и cleanup. Файлы plugin-elysia/tests/{server-module,application-paths}.test.ts.
   - [x] ServerModule/defineServer, loader/migration, application root,
         dev/production/build и cli/server exports.
   - [x] Мигрировать fixtures/examples/package smoke; проверить unit + integration.
2. Nullable response headers.
   - [x] RED: наследование/переопределение удаления, native/default headers,
         валидаторы/условные запросы, request ID, несовместимые метаданные/CSP.
   - [x] Схемы server/CLI, политика заголовков, frontend/dev/health wiring.
   - [x] Проверить dev/preview/standalone и потоковые ответы.
3. Доставка.
   - [x] Отдельный code-simplifier и craftsmanship review, независимое ревью.
   - [x] Обновить SERVER/CONFIGURATION/REFACTOR/основной дизайн и STATUS.
   - [x] Полный pnpm check и final diff. Коммит — только по запросу.

## Фокус ревью

- Setup не теряется при basePath и возвращённом Elysia; локальные route-hooks не протекают наружу.
- Ранние ответы, ошибки, lifecycle, HTTP/WS cleanup сохраняют semantics Elysia.
- Старый файл не игнорируется молча; production не исполняет серверный модуль при build.
- Null остаётся операцией удаления, а не строкой "null" или отсутствием настройки.
- Удалённые валидаторы и запрет транспортных подмен соответствуют HTTP-ответам.
