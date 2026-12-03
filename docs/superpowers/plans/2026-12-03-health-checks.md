# План реализации health checks

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** Встроенные проверки состояния и ограниченное ожидание запросов при остановке.
**Architecture:** Health routes принадлежат Elysia-провайдеру и выполняются на уровне Bun до пользовательских hooks. Общий lifecycle связывает готовность и закрытие соединений в dev/production; preview использует production.
**Tech Stack:** Bun 1.4.5, Elysia 1.4.32, TypeScript, bun:test.
**Spec:** ../specs/2026-12-03-health-checks-design.md.

## Ограничения

- Четыре пути в корне; GET/HEAD, 200/503, no-store; другие методы 405.
- Нет сетевых проверок зависимостей и новых настроек.
- Drain HTTP до 5000 мс, затем принудительное закрытие; WebSocket закрываются сразу.
- Core не знает HTTP; сигналы принадлежат CLI и standalone entry.
- Сохранить посторонние изменения docs/STATUS.md и assets/. Не выполнять commit/push.
- Работа в текущем checkout согласно git skill; реализация уже разрешена пользователем.

## Фокус ревью

- Пользовательский точный health route, wildcard, onRequest и native serve.routes не заменяют проверки.
- Непустой basePath, внешние префиксы и CSP не меняют пути или no-store.
- Dev до afterListen ещё не готов; startup не сбрасывается при stopping.
- Повторный close ожидает то же завершение; startup failure закрывает ресурсы.
- SSE, пользовательский WebSocket и backend WebSocket не задерживают выход сверх лимита.

## Задача 1 — Health endpoints

Файлы: новый packages/plugin-elysia/src/health.ts, изменения dev.ts/production.ts,
новый packages/plugin-elysia/tests/health.test.ts.
Контракт: createHealthChecks(csp?) предоставляет routes, markStarted(), markStopping().

- [x] Добавить реальные HTTP-тесты dev/production: 200 JSON, HEAD без тела, POST 405, no-store; проверка приоритета над auth/wildcard/native route и независимости от basePath.
- [x] Запустить bun test packages/plugin-elysia/tests/health.test.ts и подтвердить отказ.
- [x] Реализовать native routes и переходы startup/readiness; подключить после подготовки приложения, отметить запуск после listen/afterListen.
- [x] Проверить переходы состояний и повторить тесты.

## Задача 2 — Остановка

Файлы: новый packages/plugin-elysia/src/lifecycle.ts, изменения dev.ts/production.ts,
packages/cli/src/application/signals.ts, тесты health.test.ts и tests/integration/signals.test.ts.
Контракт: createServerLifecycle(app, health) предоставляет websocket и close(force?): Promise<void>.

- [x] Добавить failing tests завершения текущего запроса, повторного close, закрытия WebSocket и принудительного обрыва бесконечного потока через 5 секунд.
- [x] Реализовать graceful stop с сохранённой ссылкой на Bun server, дедлайном и делегированием штатному WebSocket dispatcher Elysia.
- [x] Увеличить внешний предел CLI/standalone до 7 секунд, оставив 2 секунды остальным ресурсам; обновить subprocess timeout tests.
- [x] Запустить health и signal tests, существующие dev bridge и WS-регрессии.

## Задача 3 — Сквозная проверка и документация

Файлы: новый tests/integration/health.test.ts; docs/SERVER.md, docs/STATUS.md,
docs/superpowers/specs/2026-12-01-micro-chef-design.md.

- [x] Проверить build → preview → перенесённый standalone и dev через реальные HTTP-запросы.
- [x] Обновить SERVER с контрактом, Kubernetes probes и shutdown budget.
- [x] Выполнить code-simplifier, финальный craftsmanship и независимое ревью.
- [x] Выполнить pnpm check, проверить diff и записать фактические результаты в STATUS.

## Решения исполнения

Авторизация на реализацию получена в чате. План исполняется здесь без повторного согласования.

Результат: pnpm check 28/28, 235 unit, 102 integration/compatibility, 36 Chromium,
8 tarballs; Windows CI не запускался. Независимое ревью выявило два дефекта:
HEAD Content-Length и watchdog после cleanup. Оба воспроизведены и исправлены.
Дополнительный tests/integration/health-shutdown.test.ts проверяет зависший handler
в preview и standalone. Существующие проверки CLI signals сохранены и изолированы
в дочерних процессах, поскольку watchdog после сигнала намеренно остаётся активным.
