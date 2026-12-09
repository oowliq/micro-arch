# План совместимости с __MAIN_MFE_BASE_PATH

**Цель (исправление 2026-12-09):** старый код читает общий префикс стенда
до запуска приложения и добавляет собственный mount.

**Архитектура:** HTML-bootstrap в Rsbuild; D (либо `/`) записывает существующий
HTML transformer Elysia. URL bootstrap сохраняет D+A+B. Core, federation runtime и публичный ChefConfig
не меняются. Новых зависимостей нет.

**Стек:** Bun, TypeScript, Rsbuild 2.3.6, Elysia, Chromium.

**Дизайн:** [контракт](../specs/2026-12-08-main-mfe-base-path-design.md).

## Реализация и проверка

- [x] Добавить регрессии в deployment unit tests, HTML integration tests
      и browser application-addressing; подтвердить отсутствие global до реализации.
- [x] Добавить bootstrap asset/tag в `application-addressing.ts`, общий
      атрибут в runtime/internal и его преобразование в Elysia `deployment.ts`.
- [x] Проверить root, D+A+B, раннее чтение, remote isolation, CSP и CDN.
- [x] Выполнить отдельный code-simplifier и финальное ревью типов,
      имён, порядка выполнения, границ и diff.
- [x] Обновить DEPLOYMENT, руководство сайта и STATUS; выполнить `pnpm check`.

## Фокус ревью

Синхронный bootstrap раньше app; root `/` без лишнего trailing slash;
CDN не меняет mount host; build env не запекаются; без HTML remote не
перезаписывает значение. HTML hooks пользовательского кода остаются доверенными.
