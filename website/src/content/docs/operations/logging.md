---
title: Логирование и диагностика
description: Русский вывод CLI, NDJSON в production, request ID, структурированные ошибки, фильтры уровня и перехват console.
sidebar:
  order: 1
---

CLI, Chef-плагины, сервер и сборщик используют единый Logger. В терминале вывод предназначен для чтения человеком; при `NODE_ENV=production` стандартный reporter пишет по одной JSON-строке на событие. Формат выбирается по окружению процесса, а не по `--mode`.

## Текстовый вывод

```text
INFO @demo/catalog › Сервер приложения готов
WARN @demo/catalog › GET /missing → 404 · 1.8 мс · request-42
```

Метки INFO, SUCCESS, WARN, ERROR, DEBUG не переводятся. Сообщения самого Micro Chef, help и ошибки конфигурации — русские. Пути, code frames и произвольная сторонняя compiler diagnostics сохраняют исходный текст.

По умолчанию в префиксе остаётся первая заданная область — имя приложения. Дочерние logger не удлиняют каждую строку. С `--debug` видна полная цепочка источников. У самостоятельного серверного logger область Elysia, имя приложения сохраняется в структурированных service fields.

Цвета включаются только в интерактивном TTY. В pipe, CI и при `NO_COLOR` нет ANSI и анимации. INFO/SUCCESS/DEBUG идут в stdout, WARN/ERROR — в stderr. Help и version остаются отдельным текстом без служебного префикса.

## Сводка команды

Build/dev/preview показывают приложение, mode, адрес либо output directory. Target выводится для build; basePath — если отличается от корня. Dev показывает HMR и локальные/сетевые адреса. Готовность объявляется после запуска provider.

Раздел «Бекенды» содержит `from → to`; «Фронтенды» — `имя → адрес`, один раз для remote. Пустые секции пропускаются. Сводка не проверяет соединение с upstream: наличие строки не означает успешный запрос к сервису.

Внешний путь с `CHEF_DEPLOYMENT_PREFIX`/`CHEF_APP_PREFIX` показывается отдельно. Локальный адрес относится к серверу после снятия ingress-префиксов. Preview и standalone используют сведения из build, а build обозначает proxy как настройки будущего запуска. Общий SUCCESS build появляется только после успешной сборки frontend и сервера.

Userinfo, query и fragment в URL сводки скрываются; server options, headers, attributes и значения env в неё не включаются. Длинные адреса не обрезаются, перенос зависит от терминала. Это правило сводки не является универсальной очисткой всех пользовательских сообщений.

## Production NDJSON

Пример события ниже отформатирован для чтения; фактический вывод занимает одну строку:

```json
{
  "@timestamp": "2026-12-08T10:00:00.000Z",
  "ecs.version": "8.11.0",
  "log.level": "info",
  "service.name": "@demo/catalog",
  "service.environment": "production",
  "log.logger": "Elysia",
  "message": "HTTP-запрос обработан",
  "event.dataset": "micro-chef.http",
  "event.action": "http_request",
  "http.request.id": "request-42",
  "http.request.method": "GET",
  "url.path": "/api/items",
  "http.response.status_code": 200,
  "event.duration": 2300000
}
```

`NODE_ENV=production` действует и на build, если задан для процесса сборки. Один standalone может менять формат при запуске без пересборки. `--mode production` сам по себе JSON не включает. Для контейнера достаточно собрать stdout/stderr обычным агентом логов; обязательного подключения Chef к Elasticsearch нет. Метаданные Pod и container добавляет ваша система сбора.

## Access log

Dev, preview и standalone записывают метод, pathname, фактический HTTP-статус, request ID и длительность до готовности ответа. `event.duration` выражается в наносекундах. Это не время полной передачи тела: SSE и большие скачивания не буферизуются и не задерживают событие до окончания потока.

| Статус                    | Уровень |
| ------------------------- | ------- |
| До 400, включая redirects | INFO    |
| 4xx                       | WARN    |
| 5xx                       | ERROR   |

Health checks тоже входят в access log. WebSocket логирует handshake со статусом 101, не отдельные сообщения. Ошибка backend может дать отдельное proxy error событие и HTTP-событие с тем же ID: они описывают разные стороны одной операции.

Query, request/response headers, Cookie, Authorization, тела запросов и env автоматически не записываются. Pathname и явно переданные сообщения остаются видимыми. Поэтому чувствительные данные не следует кодировать в path и затем рассчитывать на их удаление logger.

## Request ID

Входящий `X-Request-ID` сохраняется, если содержит от 1 до 128 символов ASCII: букв, цифр, `.`, `_` или `-`. Иначе создаётся UUID. ID возвращается клиенту и передаётся backend; ошибки прокси используют ту же корреляцию.

```http
X-Request-ID: catalog-request-42
```

Явное `X-Request-ID: null` в response headers скрывает только ответный заголовок. Внутренний ID access log и upstream request сохраняется. Задавать всем запросам фиксированный строковый ID через headers нельзя.

## Собственные сообщения и ошибки

В Chef plugin используйте `context.logger`, в Rsbuild plugin — `api.logger`. Сервер получает logger в контексте `setup` и `routes`:

```ts
import { defineServer } from "@micro-chef/cli/server";

export default defineServer({
  routes(app, context) {
    return app.get("/api/version", () => {
      context.logger.info("Запрошена версия приложения", {
        "event.action": "version_requested",
      });

      return { version: "1" };
    });
  },
});
```

Второй аргумент — необязательные плоские `LogFields`. Для ошибки передайте стандартный Error:

```ts
context.logger.error("Не удалось получить данные каталога", {
  error: new Error("Сервис недоступен"),
  "event.action": "catalog_fetch_failed",
});
```

В production сериализуются `error.type`, `error.message`, `error.stack_trace` и цепочка cause. Произвольные свойства Error не дампятся. Ошибки схемы, разбора тела и подписи cookie Elysia очищаются от исходного диагностического текста и stack: они способны содержать проверяемые body, query или headers.

При загрузке `chef.config.ts`, выполнении `setup` и contributors Chef скрывает исходные исключения и цепочки их причин даже с `--debug`. Текст `ChefError`, который плагин возвращает из `setup` или contributor, остаётся публичным.

Это не делает любой Error безопасным автоматически: не помещайте секреты в его message/cause. Обычные строки и поля приложения не проходят универсальное удаление секретов. Старый Logger с одним аргументом совместим, но может игнорировать structured fields. Собственная реализация logger отвечает за свой формат.

## Уровни

Итоговый Rsbuild `logLevel` фильтрует сообщения сборщика, сводки и runtime logs. Значение сохраняется в артефакте для preview/standalone.

| Уровень   | Что остаётся                                   |
| --------- | ---------------------------------------------- |
| `silent`  | Runtime-сообщения отключены                    |
| `error`   | Ошибки                                         |
| `warn`    | Ошибки и предупреждения                        |
| `info`    | Дополнительно обычные события и успех          |
| `verbose` | Дополнительно debug при явном разрешении debug |

Debug включается явно. До получения итоговых настроек ранние сообщения используют уровень CLI. Отсутствие readiness-сводки при `warn` или `silent` не означает, что сервер не запустился: для автоматической проверки используйте [health](../../server/health/).

## Перехват `console`

CLI направляет `console.log/info/warn/error/debug` в общий Logger до загрузки окружения и пользовательского config. Перехват сохраняется до конца cleanup и восстанавливается после успешного завершения и ошибки. Глобальные help/version не устанавливают его; проектный help сохраняет собственный чистый вывод.

Preview/standalone применяют уровень из артефакта до импорта серверных модулей. `console.log/info` становятся INFO, warn — WARN, error — ERROR, debug — DEBUG. Аргументы и `%s`/`%d`/`%o` форматируются через `node:util.format`; обычный объект становится частью message, а не ECS-полями. Первый Error дополнительно передаётся сериализатору stack/cause.

Перехват глобален в пределах процесса. Независимые одновременно работающие приложения следует запускать отдельными процессами. `captureConsole(logger)` из Core возвращает идемпотентную функцию восстановления; вложенные области освобождаются в обратном порядке. Logger, сам вызывающий console, использует сохранённый метод без бесконечной рекурсии.

Прямые записи в `process.stdout`/`stderr`, старые сохранённые ссылки на console methods, `console.table/trace/time`, отдельные Console, workers и дочерние процессы этим адаптером не охватываются. Поэтому JSON-формат стандартного logger не гарантирует, что произвольная сторонняя библиотека никогда не напишет обычный текст напрямую в stream.

## Границы диагностики

Обычные Elysia routes, ранние ответы, SPA/assets, proxy и health покрыты Chef. Произвольные native Bun `serve.routes` и `serve.error` обходят Elysia middleware и требуют собственного логирования; при декларативных headers/CSP такие native routes дополнительно запрещены.

При диагностике проверяйте command, mode, NODE_ENV, logLevel, request ID и этап возникновения ошибки. Отсутствие исходного server module в runtime-контейнере нормально: выполняется build snapshot. Отсутствие новых env в уже открытой вкладке также ожидаемо до перезапуска и перезагрузки. Другие частые случаи разобраны в [устранении проблем](../troubleshooting/).
