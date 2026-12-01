# План scoped federation

**Цель:** реализовать согласованные имена, remotes и URL.
**Дизайн:** ../specs/2026-12-01-scoped-federation-design.md
**Стек:** Bun, TypeScript, Zod, Rsbuild 2.3.6, MF 2.9.4.

## Ограничения

Core не зависит от backend; schema принадлежит CLI. Русские ошибки без входных секретов. Windows остаётся целевой платформой; локальная проверка не заменяет Windows CI.

## Проверки риска

Неверные/отсутствующие scope, одинаковые имена в разных scope, дубликаты remotes, entry с неверным протоколом, чанки через один origin и через абсолютный entry.

## Задачи

- [x] Добавить падающие проверки schema: обязательный scope, массив remotes, entry и дубликаты. Запустить bun test packages/cli/tests/config.test.ts.
- [x] Обновить schema/types/resolve; хранить scope отдельно от name. server.base — /scope/name/; dev/output assetPrefix — auto, явный assetPrefix сохраняется.
- [x] Добавить адаптер remotes в plugin-module-federation: collision-free native container name, scoped import alias, default/explicit entry. Обновить native validator.
- [x] Мигрировать fixtures/examples и tarball consumer. Проверить реальные browser requests в dev/preview для одного origin, абсолютного и нестандартного entry.
- [x] Обновить README, основной дизайн, REFACTOR и STATUS. Выполнить pnpm check, проверить diff.

Исполнение последовательно в текущей сессии; утверждённый контракт не требует повторного согласования.
