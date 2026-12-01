# Настоящий серверный плагин — план реализации

> Исполнение: superpowers:executing-plans, в текущей сессии с сохранением существующего diff.

**Цель:** подключать сервер через ChefPlugin и исключить Elysia из зависимостей Rsbuild.
**Архитектура:** @micro-chef/server содержит контракты/выбор провайдера; Elysia регистрирует реализацию; CLI составляет пресет.
**Стек:** существующие Bun, TypeScript, pnpm, Turborepo; новых внешних зависимостей нет.
**Дизайн:** ../specs/2026-12-01-server-plugin-design.md.

## Ограничения

Core не зависит от HTTP. Setup синхронный и ленивый. Конфигурация и сторонние плагины — доверенный код. Русские ошибки, LIFO cleanup, строгие порты, PUBLIC env, basePath и platform-инварианты сохраняются. Windows требует CI.

## Риски ревью

- Несколько провайдеров: ошибка до запуска сборщика.
- Ошибка серверной сборки/startup: закрыть уже созданный compiler/dev server.
- Замена Elysia: dev/build/preview исполняют выбранный provider, сохраняют overrides.
- Help/сторонняя команда: не импортировать Elysia, ts-morph, Rsbuild.
- Standalone: выбранный preset не тянет build-only импорты и сохраняет configure/runtime env.

## Этапы

- [x] Добавить падающие контрактные проверки ChefPlugin и отсутствия зависимости Rsbuild от Elysia.
- [x] Реализовать packages/server/src/{types,provider,index}.ts, перенести общий BackendProxy/normalizeBackends; проверить отсутствие/конфликты provider.
- [x] Добавить plugin-elysia/src/plugin.ts и preview.ts, связать команды Rsbuild с ServerProvider, сохранить cleanup и ленивость.
- [x] Подключить пресет (выбор через preset заменил первоначальный serverPlugin), schema/resolution и AST-проекцию; обновить manifests/lockfile и шесть tarballs.
- [x] Проверить сторонний provider, lazy imports, отказ/cleanup/overrides и прежние интеграции.
- [x] Выполнить code-simplifier, craftsmanship review, pnpm check, финальный diff; обновить STATUS/REFACTOR/SERVER/README.

## Итог

Реализация и проверки завершены. Решение после ревью: единый server.configure передаётся через нейтральный opaque callback и сужается Elysia; factory callback удалён. Preview проверяет AbortSignal после импорта. Оба случая воспроизведены RED→GREEN. Финальный cold pnpm check: 21/21 задач, 89 unit/integration, 10 Chromium, 6 tarballs, format/lint/typecheck. Windows CI не выполнялся. Коммиты не создавались, предшествующий diff сохранён.
