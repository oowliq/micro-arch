# Повторный выбор feature — план

> **For agentic workers:** использовать superpowers:executing-plans.

**Goal:** Подхватывать появившийся feature при новой загрузке без restart точки входа.
**Architecture:** Повторный выбор gateway manifest, stateless source-bound URL
ресурсов, индивидуальные auth responses. Legacy server-only остаётся совместимым.
**Tech Stack:** Bun 1.4.5, TypeScript, MF 2.9.4, Chromium.
**Spec:** [дизайн](../specs/2026-12-11-feature-proxy-reselection-design.md).

## Ограничения и фокус проверки

Без options/ingress и произвольных upstream; cookies не смешиваются между
пользователями; старые страницы не переключают источник. Проверить malformed
source URL, разные реплики, auth challenge, cookie подпути и delete.

## Выполнение

- [x] Unit regression в tests/proxy.test.ts: default → feature; старый bound API остаётся default.
- [x] paths.ts: source/resourceMount; manifest.ts: auto publicPath на выбранный URL;
      proxy.ts: fresh selection только gateway, bound transport без fallback.
- [x] headers.ts и auth-routes.ts: сохранить login/logout и cookie scopes при bound URL.
- [x] Chromium: два одновременно открытых поколения страниц, async JS/CSS/API.
- [x] Code-simplifier, craftsmanship, review, docs/STATUS, pnpm check и final diff.

Коммит только по отдельному запросу пользователя.
