# Единая адресация приложения — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** единые appUrl и runtimeConfig в dev, strip/preserve ingress и feature deploy, с собственным адресом каждого remote.

**Architecture:** runtime разрешает URL относительно собственной компиляции; Elysia монтирует пользовательские маршруты под basePath. CHEF_APP_PREFIX и CHEF_DEPLOYMENT_PREFIX меняют только публичную границу, HTML и HMR. API proxy отделён от read-only proxy ресурсов.

**Tech Stack:** Bun 1.4.5, TypeScript, Rsbuild 2.3.6, MF plugin 2.9.4, Elysia 1.4.32, Zod, pnpm/Turbo.

**Spec:** `docs/superpowers/specs/2026-12-03-application-addressing-design.md`.

## Global Constraints

- Core не знает HTTP или сборщик; относительные импорты без .js.
- Русские сообщения и документы, нейтральные примеры, явные ошибки без секретов.
- Windows x64 сохраняется целевой платформой; локальные проверки не заменяют Windows CI.
- Не менять чужой assets/; коммит/push не запрошены и не выполняются.
- Реализация автором в текущей feat/mvp; независимое итоговое ревью и code-simplifier обязательны.

## Review Focus

- Deep route и вложенный remote не используют адрес страницы для собственного сервера — задача 5.
- CDN/native publicPath override без publicUrl не ведёт API на CDN — задачи 1, 3, 5.
- Prefix пользователя Elysia, hooks и WebSocket переживают mount — задача 2.
- API proxy не передаёт cookies/authorization без opt-in и не допускает path escape — задача 4.
- Переносимый build и HMR не удваивают A/D; обычный absolute remote в feature host сохраняет origin — задача 5.

## Task 1: Resolver и конфигурация

**Files:** runtime/src/app-url.ts, runtime/src/config.ts, runtime/src/index.ts, runtime/src/paths.ts; server/src/types.ts; cli/src/configuration/schema.ts; runtime/tests/app-url.test.ts; cli/tests/config.test.ts.

**Interfaces:** appUrl(path: string): string; внутренний resolveAppUrl(path, context) получает assetBase/publicUrl/automaticAssets/pageUrl/deploymentPrefix. Compile constants `__CHEF_SERVER_PUBLIC_URL__`, `__CHEF_AUTO_ASSETS__`; public override optional. ServerOptions.publicUrl?: string. FederationRemote.serverProxy?: { credentials?: boolean }.

- [x] Написать тесты resolver: собственные origins, feature, query/fragment, CDN отказ, опасные пути и readonly proxy.
- [x] RED: bun test packages/runtime/tests/app-url.test.ts.
- [x] Реализовать resolver; loadRuntimeConfig без аргумента использует appUrl('/chef-runtime.json'). Сохранить read-only доступ именно к служебному config endpoint.
- [x] Добавить schema publicUrl без credentials/query/hash и schema serverProxy, проверить resolve/preset.
- [x] GREEN: runtime и CLI unit tests (после build зависимостей).

## Task 2: Mount и внешняя граница сервера

**Files:** plugin-elysia/src/application.ts, deployment.ts, static.ts, dev.ts, production.ts, plugin.ts; server/src/types.ts; plugin-elysia/tests/deployment.test.ts, runtime-config.test.ts; integration/application-addressing.test.ts.

**Interfaces:** createApplication(..., basePath = '') монтирует пользовательское приложение; readAppPrefix(): string; transformDeploymentHtml(response, D, A = '') меняет только помеченные Chef assets. ServerDevelopmentInput.base?: string, resourceProxies?: ResourceProxy[].

- [x] RED: пользовательский /backend-env при B=/app доступен только на /app/backend-env; root не меняется. Проверить hooks, nested prefix и ws.
- [x] Реализовать mount через Elysia group/use, сохраняющий lifecycle и WebSocket.
- [x] RED: D+A появляются в собственном script/link, но A не применяется к авторским/external assets; meta содержит только D.
- [x] Реализовать чтение A при запуске, static redirects и dev HTML/HMR boundary.
- [x] GREEN: unit Elysia и направленная integration с strip/preserve.

## Task 3: Связь со сборщиком и HTML

**Files:** plugin-rsbuild/src/html-assets.ts, mapped-config.ts, backend.ts, compose-config.ts; plugin-module-federation/src/plugin.ts/runtime.ts; integration/html-assets.test.ts.

**Interfaces:** compile constants устанавливаются из конечного Rspack config, не из раннего ChefConfig; runtime auto/publicUrl защита после native hooks. HTML tags emitted assets получают data-chef-asset. Local proxy entries разрешаются относительно appUrl, ordinary remotes — deploymentPath.

- [x] RED: приложение с appUrl, HTML-generated script и авторской root-relative ссылкой за A/D; custom publicPath без publicUrl даёт ошибку до fetch.
- [x] Добавить Rsbuild plugin для constants и маркировки только compilation assets при auto.
- [x] Передать нормализованный B серверу; HMR учитывает D+A с внутренним B.
- [x] Отклонить shared @micro-chef/runtime, включая нативный MF override.
- [x] GREEN: config/integration/compat tests по изменённым границам.

## Task 4: Opt-in server proxy remote

**Files:** plugin-module-federation/src/config.ts/remotes.ts/plugin.ts; server/src/types.ts; plugin-elysia/src/remote-server-proxy.ts/dev.ts/production.ts; integration/federation-proxy.test.ts; plugin-elysia/tests/remote-server-proxy.test.ts.

**Interfaces:** readonly prefix /__chef/remotes/<name>/ остаётся прежним. При serverProxy используется asset prefix /__chef/apps/<name>/assets/ и server prefix /__chef/apps/<name>/server/. ResourceProxy.server?: { prefix: string; credentials: boolean }. appUrl меняет suffix assets/ на server/ только у соответствующей схемы. Сопоставления монтируются под B; runtime local entries используют public mount host.

- [x] RED: opt-in GET/POST/query/body и WS; default strips Cookie/Authorization/Set-Cookie; credentials:true разрешает явно; path traversal не покидает target.
- [x] Реализовать отдельный handler с переиспользованием backend proxy/WS lifecycle, не расширяя resource handler.
- [x] Dev и prod получают общий список resourceProxies через provider; прежний dev middleware заменяется серверным обработчиком.
- [x] GREEN: old readonly proxy и новые API/WS сценарии вместе.

## Task 5: Сквозная проверка, миграция и refinement

**Files:** tests/browser/application-addressing.test.ts, deployment*.test.ts, runtime-config*.test.ts, scripts/verify-package.ts; README.md, docs/DEPLOYMENT.md, SERVER.md, RUNTIME-CONFIG.md, CONFIGURATION.md, REFACTOR.md, STATUS.md, основной дизайн.

- [x] RED→GREEN: одна root-сборка в local/strip/two feature prefixes, standalone и preview, independent remote без HTML, preserve B, CSS/chunks и API.
- [x] Проверить dev HMR с A+D, API proxy, absolute normal remote в feature host, CDN explicit/implicit; мигрировать старые fixtures под новый mount.
- [x] Обновить документы и packaging consumer для appUrl; сохранить явные ограничения credentials/CDN.
- [x] Выполнить code-simplifier и финальный craftsmanship pass.
- [x] pnpm check, затем независимое whole-diff ревью, исправления с regression tests.
- [x] Обновить STATUS фактическими результатами, перечитать final diff; не объявлять Windows проверенной.

## Ledger

- План и дизайн согласуются по A/B/D; implementer interfaces описаны выше.
- Ruling: продолжать в текущем checkout без нового worktree и повторных запросов — пользователь дважды разрешил реализацию, отслеживаемые изменения до начала только наши документы.
- Ruling: коммиты не выполняются — пользователь их не просил, локальный git skill запрещает автоматические коммиты.
- Ruling: read-only proxy сохраняет loadRuntimeConfig GET для /chef-runtime.json — уже поддерживаемая безопасная функциональность; appUrl для произвольного API через него отклоняется.
- Task 1–4: реализованы и проверены направленными unit/integration/Chromium тестами. Старый dev middleware удалён; его transport-тесты сохранены на общем handler.
- Task 5: code-simplifier выполнен; упаковочный consumer использует appUrl, документы описывают миграцию.
- Final: Ruling: сегмент __chef зарезервирован в mount/env/remote entry — явная валидация устраняет неоднозначность proxy без дополнительного сетевого bootstrap; цена — такие пользовательские пути нужно переименовать.
- Final: fixed scheme-like API path — application paths cannot escape the owning server RED→GREEN.
- Final: fixed Elysia serve/websocket/start/stop — application mount preserves server settings and start/stop hooks RED→GREEN, фактический HTTP 413 и lifecycle.
- Final: fixed late HMR override — HMR through prefixes, native=true (включая order: post) RED→GREEN с CSS update без reload.
- Final: fixed namespace ambiguity — reserved proxy namespace и deployment-prefix tests RED→GREEN; явная валидация вместо эвристики прямого mount.
- Final: полный TURBO_FORCE=true pnpm check 28/28 без кеша: 201 unit, 87 integration/compat, 35 Chromium, 8 tarballs, lint/types/build/format. Отложенных minors нет. Windows и реальный Kubernetes вне локального прогона, не объявлены проверенными.
- Final: refinement и diff review завершены; текущая ветка сохранена без коммита/push. План остаётся в документации как запись решений.
