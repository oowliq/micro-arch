# План: runtime-префикс стенда

> Исполнение: superpowers:executing-plans, последовательно в текущей сессии.

**Цель:** один артефакт для root/feature deploy и deploymentPath для MFE без HTML.
**Архитектура:** браузерный runtime, meta bootstrap, серверная выдача HTML,
MF runtime plugin до регистрации remote. Без изменений OpenAPI.
**Стек:** Bun, TypeScript, Rsbuild 2.3.6, MF 2.9.4, Playwright.
**Дизайн:** ../specs/2026-12-03-deployment-prefix-design.md.

## Ограничения

Core не меняет зависимости. Примеры нейтральные. Конфигурация/плагины доверенные.
Windows x64 обязателен, но проверка на macOS не заменяет Windows CI.
Чужой каталог assets/ не изменять. Коммит запрошен после реализации; push не запрошен.

## Фокус ревью

- Вложенный remote получает префикс до manifest fetch.
- Невалидные пути не могут выйти из feature deploy.
- HTML и контекст не кешируются между стендами; CSP не требует unsafe-inline.
- Dev HMR и proxied remotes сохраняют корректные внутренние пути.
- Абсолютные внешние entries/assets не меняются.

## Шаги

- [x] Runtime: добавить failing path tests в packages/runtime/tests; выполнить
      RED. Реализовать deploymentPath и внутренние функции нормализации;
      добавить package/tsconfig/tsdown exports. Выполнить GREEN.
- [x] HTML: failing server tests на meta, JS/CSS, query, CDN и cache headers;
      реализовать packages/plugin-elysia/src/deployment.ts и подключить в dev/static. Rsbuild добавляет
      пустой meta при build, не встраивая env. Проверить env до открытия порта.
- [x] Federation: добавить runtime plugin beforeRegisterRemote в отдельный
      browser entry. Подключить стандартным Chef MF-плагином. Проверить nested
      remotes реальным Chromium-тестом, наблюдая RED до реализации.
- [x] Сквозной тест: один build, три контекста, remotes без HTML, API из обоих,
      глубокий URL, lazy chunk и CSS, preview/standalone; дополнительно dev/HMR.
- [x] Упаковка: включить runtime tarball и настоящий импорт helper потребителем.
- [x] Документация: DEPLOYMENT.md, README, STATUS, актуализировать дизайн.
- [x] Применить code-simplifier, финальный craftsmanship review, pnpm check,
      независимое ревью и git diff. Исправить обнаруженные дефекты.

## Решения исполнения

Работа в текущем checkout согласно git skill. Контракт уже обсуждён и выбран
пользователем; дополнительного согласования не требуется. Основной сценарий
инфраструктуры — снятие префикса внешним роутером, как в обсуждении.

## Результат

Все пункты проверены. Итоговый pnpm check: 28/28 задач, 177 unit,
84 integration/compatibility, 26 Chromium, 8 tarballs; Windows CI не запускался.
Независимое ревью выявило dev redirect вне deployment; исправлено с RED→GREEN.
Уточнения исполнения: контекст хранится в неизменяемом Symbol.for-свойстве
страницы, чтобы разные копии runtime не расходились после изменения DOM;
сжатый HTML явно распаковывается перед HTMLRewriter. HMR согласует публичный
префикс и внутренний путь Rsbuild. Push не выполнялся.
