# План общей CSP в Elysia

> **For agentic workers:** Use superpowers:executing-plans for inline implementation and one final independent review.

**Goal:** Утверждённое пользователем расширение security.csp на все HTTP-ответы Elysia.
**Spec:** docs/superpowers/specs/2026-12-02-csp-design.md, дополнение об Elysia.
**Architecture:** Rsbuild вычисляет политику и передаёт типизированный CspHeader
в server provider для dev/build. Elysia применяет её к финальному Response;
обычные headers остаются совместимыми с альтернативными провайдерами.
**Tech Stack:** Elysia 1.4.32, Bun 1.4.5, TypeScript, Playwright.

## Ограничения и проверка

Работа в текущем checkout, сохранить предыдущую реализацию CSP и STATUS.
Core не меняется. Не читать тело Response и не ломать WebSocket upgrade.
Существующая CSP маршрута/upstream сохраняется отдельной политикой;
reportOnly не удаляет enforcing CSP. Без управляемого CSP поведение прежнее.
Коммит/push не запрошены, Windows не считать проверенной без CI.

## Шаги

- [x] RED тесты приложения: routes/static/early/errors/returned app/async plugin,
      redirects/204/304, headers/cookies/stream, CSP composition и отключение.
- [x] Добавить опциональный csp?: CspHeader в ServerBuildSettings и
      ServerDevelopmentInput; Rsbuild передаёт уже вычисленный заголовок.
- [x] Elysia createApplication(configuration, context, csp?) подключает один
      response wrapper после configure/modules. Dev и production передают csp.
- [x] GREEN unit и provider tests, typecheck.
- [x] Сквозные HTTP dev/preview/standalone и browser custom HTML CSP;
      существующие MF/HMR/proxy/opaque-body сценарии не должны регрессировать.
- [x] Code-simplifier, craftsmanship, независимое ревью и pnpm check.
- [x] Документация, STATUS, финальный diff; без commit/push.

## Решение по API Elysia

Проверены реальные HTTP-ответы Elysia 1.4.32. Поздний mapResponse не охватывает
ранее зарегистрированные routes/early/error, headers после configure оставляет
native static responses и native 404 без заголовка; raw Response может
перекрыть defaults. Для финальной границы используется Elysia.wrap,
помеченный upstream как internal. Зависимость изолируется в одном маленьком
модуле и проверяется через реальные HTTP, WebSocket/HMR и обе формы configure.
При обновлении Elysia эту совместимость нужно перепроверить; приватные поля
роутера и event-массивы не изменяются.

## Результат проверки

pnpm check: 22/22 задач, 134 unit, 78 integration/compatibility,
19 Chromium scenarios и 6 tarballs на macOS arm64. Windows не запускался.
Ревью исправлено с RED→GREEN для AOT, serve.routes/serve.error и MIME;
повторное независимое ревью без блокирующих замечаний. Ограничение native
static optimization/автоматического ETag описано в SERVER и дизайне.
