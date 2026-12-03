# Информативный вывод Micro Chef — план реализации

**Goal:** единый заголовок с версией и правдивые сводки build/dev/preview.
**Architecture:** форматирование и серверные сведения в @micro-chef/server;
Rsbuild передаёт resolved routes, MF contributor — записи подключений,
Elysia выводит сохранённые сведения production после listen.
**Tech Stack:** TypeScript, Bun, существующая cli-table3 0.6.5.
**Spec:** ../specs/2026-12-03-command-output-design.md

## Ограничения

Русский текст, Logger, logLevel, отсутствие утечки секретов, без изменений
маршрутизации. Полная совместимость интерфейсов сторонних providers.

## Проверки риска

- URL с credentials/query, escape-последовательности и длинные пути.
- basePath и внешние ingress-префиксы не смешиваются с прямым адресом.
- Preview использует snapshot, а не изменённый конфиг.
- Ошибка серверной сборки не печатает общий успех.
- silent/warn/error и help/version не получают лишнего вывода.

## Задачи

- [x] Добавить регрессии вывода и выполнить RED.
- [x] Добавить summary/table в server; зарегистрировать сведения remotes через contributor.
- [x] Подключить сводки build/dev/preview/start, версию CLI из package.json.
- [x] Выполнить code-simplifier, craftsmanship и финальный diff review.
- [x] Выполнить pnpm check, обновить LOGGING/README/STATUS фактическими результатами.
