# План ленивого обнаружения remotes

> Исполнение: superpowers:executing-plans, в текущем рабочем каталоге.

**Goal:** Вложенные относительные remotes доступны через dev-прокси без списка в host.
**Architecture:** Реестр расширяется перед ответом на manifest; Elysia обновляет
таблицу публичных маршрутов, используя существующий HTTP/WS transport.
**Tech Stack:** TypeScript, Bun, Zod, Elysia, MF 2.9.4.
**Spec:** [Контракт](../specs/2026-12-09-lazy-remote-discovery-design.md).

## Ограничения и фокус ревью

Core и production не меняются; API/JS/CSS остаются потоковыми. Проверить:
конкурентную регистрацию, сжатие/кеширование manifest, приоритет локального
host, конфликты origin/credentials, циклы и повторные exposes одного remote.

## Task 1: Реестр и dev-маршрутизация

- [x] Написать HTTP-регрессию в tests/integration/dev-remote-discovery.test.ts:
      B недоступен до manifest A, доступен сразу после него; C появляется после B;
      API/WS работают, запросы к неиспользуемым manifest отсутствуют.
- [x] Запустить регрессию до изменений, подтвердить отсутствие прокси B.
- [x] Добавить packages/server/src/remote-manifest.ts: реестр ResourceProxy,
      валидация зависимостей, атомарное добавление и защита локальных путей.
- [x] В resource-proxy.ts добавить необязательное наблюдение за manifest,
      декодирование и ограниченное чтение; обычные ресурсы оставить потоковыми.
- [x] Добавить plugin-elysia/src/dev-remotes.ts и подключить в dev.ts;
      передать application через ServerDevelopmentInput из Rsbuild.
- [x] Проверить реестр unit-тестами и HTTP-интеграцией.

## Task 2: Браузер, документация и refinement

- [x] Добавить Chromium-регрессию host → A → B → C с реальными сборками,
      CSS, async chunk и API вложенного remote.
- [x] Выполнить code-simplifier и финальный craftsmanship-проход.
- [x] Обновить STATUS, REFACTOR и руководство development.
- [x] Выполнить pnpm check и проверить финальный diff.

## Результат проверки

HTTP-регрессия воспроизвела 404 до реализации. Независимое ревью выявило
пропуск вложенных служебных manifests и перекрытие явного mount; обе ошибки
воспроизведены и исправлены. Дополнительная Chromium-регрессия проверяет два
вложенных dev-сервера перед production-зависимостями. Финальный pnpm check:
31/31 задача, 331 unit, 141 integration/compatibility, 47 Chromium, tarballs
и документация. Windows/Linux CI и внешний стенд не запускались.
