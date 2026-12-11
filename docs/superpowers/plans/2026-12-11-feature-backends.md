# Feature backend — план

> **For agentic workers:** использовать superpowers:executing-plans.

**Goal:** Автоматически выбирать Kubernetes feature Service до отправки API.
**Architecture:** Backend target resolver в Elysia, реализация DNS в существующем
feature-пакете, активация root server module по deployment и kubernetes target.
**Tech Stack:** Bun 1.4.5, TypeScript, node:dns/promises, Elysia.
**Spec:** [контракт](../specs/2026-12-11-feature-backends-design.md).

## Ограничения и фокус

Никаких env/options для новых origin/health. Никакого replay POST; endpoint errors
не являются отсутствием Service. Не менять внешние URL и local route priority.
Проверить DNS A/AAAA, malformed suffix, .svc namespaces, abort и body streaming.

## Задачи

- [x] Red: resolver registration/transport выполняются перед чтением request body.
- [x] ServerContext.target, регистрация resolver в proxy.ts, подключение dev/production;
      backend transport выбирает цель один раз и сохраняет общий deadline.
- [x] Red→green: Kubernetes hostname mapping и DNS A/AAAA resolver с pending-only dedup.
- [x] Root module активирует backend resolver автоматически для kubernetes target.
- [x] Реальные HTTP/WS и DNS fixtures, standalone/preset integration.
- [x] Code-simplifier, craftsmanship, независимый review, docs/STATUS, pnpm check, final diff.

Коммит только по отдельному запросу пользователя.

Проверено: `pnpm check` — 34/34 задачи, 404 unit, 143 integration, 53 Chromium.
Реальный Kubernetes и Windows/Linux CI не запускались.
