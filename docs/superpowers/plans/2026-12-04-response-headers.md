# План общих и backend-заголовков

> Исполнение: superpowers:executing-plans, задачи последовательно в текущей сессии.

**Цель:** общие HTTP response headers с индивидуальным наследованием и backend overrides.
**Архитектура:** схемы/типы server → CLI → provider snapshot → Elysia response boundary.
**Стек:** TypeScript, Zod, Bun, Elysia 1.4.32, закреплённый Rsbuild.
**Спецификация:** [контракт](../specs/2026-12-04-response-headers-design.md).

## Ограничения

Core не меняется. Сохраняются чужие изменения, русские ошибки без значений,
потоковая передача и управляемый CSP. Новых зависимостей нет.

## Фокус ревью

- Разный регистр заголовков: один override, дубликаты конфига запрещены.
- Пользовательский маршрут под backend prefix: общие заголовки сохраняются.
- Ошибка соединения backend: наследование и overrides сохраняются.
- Неизменяемый Response, несколько cookies и поток: тело не читается заранее.
- Build snapshot и no-store runtime/health: перезапуск не теряет настройки.

## Задача 1: Контракт и валидация

Файлы: server/src/response-headers.ts, types.ts, backend-config.ts, index.ts;
cli/src/configuration/schema.ts, cli/src/index.ts; cli/tests/response-headers.test.ts.
Интерфейс: `ServerHeaders = Readonly<Record<string, { value: string; inherit: boolean }>>`;
`serverHeadersSchema`, `responseHeadersSchema`; `BackendProxy.headers` — строки.

- [x] Написать тесты принятия конфига, замены словаря в пресете, freeze,
      неправильных имён/значений/флагов и дубликатов без утечки значений.
- [x] Убедиться в падении; добавить схемы, типы и CLI exports.
- [x] Собрать пакеты и запустить `bun test packages/cli/tests/response-headers.test.ts`.

## Задача 2: Применение и сборочный снимок

Файлы: plugin-elysia/src/{response-headers,response,csp,application,backends,dev,production,health,lifecycle}.ts;
plugin-rsbuild/src/backend.ts; plugin-elysia/tests/response-headers.test.ts;
tests/integration/response-headers.test.ts.
Интерфейс: `createResponseHeaderPolicy(headers?, backends?)` подготавливает
наборы, `selectBackend(request, backend)` отмечает выбор, `apply(request, response)`
устанавливает заголовки; application получает необязательную политику.

- [x] Написать тесты реальных ответов/маршрутов и сквозные dev/preview/standalone.
- [x] Убедиться в падении; реализовать общий wrapper, политику и wiring.
- [x] Проверить выбранные тесты, CSP и существующие backend/health проверки.

## Задача 3: Упрощение, документы и итоговая проверка

- [x] Применить code-simplifier, проверить naming/types/boundaries и финальный diff.
- [x] Документировать конфигурацию, приоритеты, наследование и ограничения в docs/SERVER.md.
- [x] Выполнить форматирование изменённых файлов и `pnpm check`.
- [x] Обновить docs/STATUS.md с фактическими результатами и ограничениями.

Ревью: исправлены условные dev GET/HEAD при no-store, объединение Vary,
согласованность frontend-метаданных и приоритет request ID. Добавлен тест
сохранения preconditions POST/PUT. Неэффективное отображение Cache-Control
в mapped-config удалено; обход 304 принадлежит dev-мосту. Итоговый
`pnpm check`: 28/28 задач; 271 unit, 111 integration/compatibility, 36 Chromium,
8 tarballs. Windows CI не запускался. Коммит не создавался.
