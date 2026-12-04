# Перехват console: план реализации

**Цель:** включить сторонние console-сообщения в общий Logger CLI и сервера.
**Архитектура:** адаптер Core, владение перехватом на границах lifecycle;
ленивая загрузка серверного модуля внутри области с сохранённым logLevel.
**Стек:** TypeScript, Bun 1.4.5, Consola 3.4.2.
**Дизайн:** [контракт](../specs/2026-12-04-console-capture-design.md).

## Шаги

- [x] Добавить регрессионные тесты CLI и подтвердить потерю config/handler/cleanup сообщений.
- [x] Реализовать captureConsole(Logger): () => void в packages/core/src/console.ts;
      проверить формат аргументов, JSON/Error, custom logger и LIFO cleanup.
- [x] Подключить перехват в packages/cli/src/application/run.ts, backend Rsbuild
      и packages/plugin-elysia/src/production.ts; изменить загрузчик в build.ts.
- [x] Подтвердить отдельным red/green тестом фильтрацию раннего импорта при silent.
- [x] Выполнить code-simplifier и финальный craftsmanship review, pnpm check.
- [x] Обновить STATUS фактическими результатами, проверить финальный diff.

## Ограничения и фокус ревью

Прямые потоки не подменяются. Вложенные captures закрываются в обратном порядке.
Не терять произвольные console-аргументы, не раскрывать дополнительные свойства
Error, не зациклить пользовательский Logger и не оставить перехват после ошибки.
Сохранить help/version и logLevel. Проверить переносимый standalone bundle.
Посторонние изменения docs/STATUS.md и assets не перезаписывать.
