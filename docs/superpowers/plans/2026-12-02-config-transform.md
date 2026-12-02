# Общий этап трансформации конфигурации

> Исторический этап. Заменён ранними configTransformers и пресетами конфигурации;
> актуальный контракт: [CONFIGURATION.md](../../CONFIGURATION.md).

> Исполнение: superpowers:executing-plans, в текущей feature-ветке.

**Goal:** дать Chef-плагинам общий async этап изменения конфигурации.
**Architecture:** CLI владеет точкой расширения и двухэтапной проверкой; Core
сохраняет нейтральность. Backend URL передаются серверному провайдеру при build.
**Tech Stack:** TypeScript, Bun, Zod, существующие extensions.
**Spec:** ../specs/2026-12-02-config-transform-design.md

## Ограничения

Русские сообщения; без новых зависимостей и источника значений из другой репы.
CLI overrides имеют приоритет. Глобальная справка не загружает проект.
Windows проверяется только CI; локальный прогон — macOS.

## Review Focus

- Шаблонный URL проходит входную проверку, невалидный результат отклоняется.
- Изменение графа плагинов и federation:false не теряется молча.
- MF не использует настройки, захваченные до трансформации.
- Preview/standalone используют URL сборки даже при другом env.
- Трансформации не вызываются повторно и останавливаются при abort.

## Задача 1: Контракт и CLI

Файлы: packages/cli/src/configuration/{schema,validation,transform}.ts,
application/run.ts, bin.ts, index.ts; packages/cli/tests/config-transform.test.ts.

- [x] Написать и запустить падающие тесты порядка, контекста, help, overrides,
      валидации, графа и отмены.
- [x] Добавить chefConfigPoint и структурную проверку до setup, итоговую после.
- [x] Перевести стандартный MF на итоговую конфигурацию; тест параметров.
- [x] Проверить unit tests и typecheck.

## Задача 2: Backend URL в артефакте

Файлы: server/src/types.ts, plugin-rsbuild/src/backend.ts,
plugin-elysia/src/{plugin,build,project-config,production,types}.ts,
tests/integration/backends.test.ts, packages/plugin-elysia/tests/project-config.test.ts.

- [x] Добавить failing regression: URL сборки при изменённом runtime env,
      отсутствие повторного выполнения трансформера.
- [x] Передать backends провайдеру, сохранить metadata и заменить исходное поле
      снимком в серверной проекции, удалив неиспользуемые build-only зависимости.
- [x] Проверить реальные dev/build/preview/standalone.

## Задача 3: Refinement и документация

- [x] Применить code-simplifier и финальный craftsmanship review.
- [x] Обновить README, SERVER, STATUS и связанные дизайны.
- [x] Выполнить pnpm check, проверить итоговый diff; коммит/push не входят.

## Итог проверки

21/21 задач без кеша, 134 unit/compatibility/integration tests, 10 Chromium
scenarios и 6 tarballs на macOS arm64. Замечания независимого ревью по getters,
деструктуризации и прямому buildProduction исправлены с RED→GREEN; enum-поля
сохраняют исходную типизацию, граница шаблонов уточнена в контракте. Конфликт
параллельных browser/integration тестов устранён отдельным портом HMR.
