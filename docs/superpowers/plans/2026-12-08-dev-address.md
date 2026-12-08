# Разделение адресов dev и production — план

> **For agentic workers:** использовать superpowers:executing-plans; выполнять шаги последовательно в текущей сессии.

**Goal:** независимо задавать адреса разработки и production.
**Architecture:** CLI владеет обеими секциями; backend выбирает адрес по команде.
**Tech Stack:** TypeScript, существующие Zod, Rsbuild и Bun.
**Spec:** `docs/superpowers/specs/2026-12-08-dev-address-design.md`.

## Ограничения

Без новых зависимостей, изменений Core/ServerProvider и автоматической смены
занятого порта. Обе секции по умолчанию `localhost:3000`. Имена в коде —
английские, пользовательские сообщения и документы — русские.

## Фокус ревью

Неполный dev-конфиг; `dev --mode production`; пресет с undefined-полями;
подмена адреса preview текущим конфигом; HMR/CSP с разными адресами.

## Шаги

- [x] Добавить падающие проверки в `packages/cli/tests/config.test.ts`,
      `config-presets.test.ts`, `packages/plugin-rsbuild/tests/config.test.ts`
      и `tests/integration/dev-address.test.ts`.
- [x] Добавить `dev` в types/schema/transform/resolve CLI и BuildConfig;
      выбрать адрес в mapped-config, обновить fallback HMR/CSP.
- [x] Проверить unit и integration; мигрировать примеры и тестовые конфиги,
      которые раньше использовали server-адрес для разработки.
- [x] Обновить README, CONFIGURATION, SERVER и актуальные дополнения дизайна.
- [x] Применить code-simplifier, выполнить итоговое craftsmanship-ревью.
- [x] Выполнить `pnpm check`, ревью final diff и обновить STATUS фактическими
      результатами. Коммит и публикация не входят в запрос.

## Результат

Реализовано в текущем checkout. Новые проверки прошли RED → GREEN.
Финальный `pnpm check`: 28/28 задач, включая 132 integration/compatibility,
39 Chromium-сценариев и 8 tarballs. Отдельный проход code-simplifier и
независимое ревью завершены; замечание о принадлежности dev.assetPrefix
к Rsbuild исправлено. Windows/Linux CI не запускался.
