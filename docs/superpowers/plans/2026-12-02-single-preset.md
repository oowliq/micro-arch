# Один пресет: план реализации

**Цель:** заменить `presets` одним `preset` с цепочкой `extends`.
**Архитектура:** CLI проверяет и раскрывает цепочку итеративно. Существующее
объединение секций и общий граф плагинов сохраняются.
**Стек:** TypeScript, Zod, Bun; новые зависимости не нужны.
**Спецификация:** ../specs/2026-12-02-single-preset-design.md

## Ограничения и фокус проверки

Не менять Core, lifecycle, merge-политику, порядок CLI overrides и защиту секретов.
Проверить циклы, длинную цепочку, повторное использование родителей, неверные
вложенные настройки и дубликаты плагинов. Чужое изменение STATUS сохранить.

## Задача 1: Контракт и композиция

Файлы: packages/cli/src/configuration/{types,schema,validation,transform}.ts;
packages/cli/tests/{config-presets,preset,config-transform,command-policy}.test.ts.

- [x] Добавить тесты порядка наследования, циклов, вложенных ошибок и глубокой цепочки; увидеть RED.
- [x] Ввести `preset?: ChefPreset` и `extends?: ChefPreset`, итеративную проверку и раскрытие.
- [x] Сохранить проверки графа и мигрировать unit fixtures; увидеть GREEN.

## Задача 2: Публичный consumer и документация

Файлы: tests/integration/{cli,environment,elysia,config-transform}.test.ts,
scripts/verify-package.ts, README.md, docs/{CONFIGURATION,SERVER,REFACTOR,STATUS}.md.

- [x] Мигрировать integration fixtures и tarball consumer на наследование стандартного пресета.
- [x] Обновить документацию и основной дизайн; сохранить исторические записи с отметкой нового контракта.
- [x] Выполнить отдельный code-simplifier и финальный craftsmanship/diff review.
- [x] Запустить `pnpm check`, записать фактический результат в STATUS.

Коммит и push не входят в запрос. Работа выполняется в текущем checkout.

## Итог независимого ревью

- [x] Отклонить Promise и другие не-конфигурационные объекты до трансформеров; регрессионный тест RED→GREEN.
- [x] Изолировать вложенные данные родителя от изменений трансформерами, сохранив идентичность плагинов/callback; регрессионный тест RED→GREEN.
- [x] Повторить refinement и `TURBO_FORCE=true pnpm check`: 22/22 задач без кеша.
