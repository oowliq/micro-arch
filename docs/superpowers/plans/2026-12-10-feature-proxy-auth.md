# Авторизация feature-прокси — план

> **For agentic workers:** использовать superpowers:executing-plans.

**Goal:** Передавать авторизацию и HTTP cookies без смешивания пользователей.
**Architecture:** credentials проходят общий транспорт; отдельный адаптер
ответов сохраняет Set-Cookie и сопоставляет Path. Реестр хранит только источник.
**Tech Stack:** Bun 1.4.5, TypeScript, Elysia, Chromium.
**Spec:** [контракт](../specs/2026-12-10-feature-proxy-auth-design.md).

- [x] Воспроизвести отсутствие credentials/Set-Cookie и challenge headers.
- [x] Передавать credentials и удалить общий кеш ответов manifest.
- [x] Сопоставить scoped-cookie Path и сохранить атрибуты/несколько заголовков.
- [x] Проверить два пользователя, HTTP/WS и Chromium login/logout.
- [x] Выполнить code-simplifier, независимое ревью и финальный craftsmanship-проход.
- [x] Обновить документацию/STATUS и выполнить pnpm check.
