# Единый вывод Micro Chef

Решение от 2026-12-01 по запросу пользователя.

- Rsbuild закреплён на 2.3.6, Module Federation — на 2.9.4.
- Логгер основан на Consola с собственным reporter (текст/JSON по NODE_ENV). Контракт доступен через Core; CLI создаёт экземпляр, plugins используют context.logger.
- Метки статуса не локализуются: INFO, SUCCESS, WARN, ERROR, DEBUG. Текст сообщений остаётся русским.
- Формат строки: `INFO @scope/name › сообщение`. По умолчанию сохраняется первая заданная область (имя приложения), дочерние источники не удлиняют префикс. У корневого CLI область отсутствует; самостоятельный сервер использует `Elysia`. С `--debug` выводится полная цепочка `micro-chef / @scope/name / Rsbuild`. Многострочные сообщения имеют отступ; предупреждения и ошибки идут в stderr, обычные события — в stdout.
- Цвета включаются только для TTY, отключаются через NO_COLOR и в CI/pipe. В неинтерактивном выводе нет анимации и управляющих символов.
- Debug включается явно. Help и version остаются чистым выводом без служебного префикса.
- Rsbuild получает отдельный customLogger через официальный API. Адреса серверов и сводка файлов выводятся Micro Chef; глобальные console/stdout не перехватываются.
- Служебные сообщения, справка, схемы конфигурации и ошибки Micro Chef — на русском. Исходная диагностика компилятора, code frames, пути и сообщения сторонних плагинов не искажаются машинным переводом; выводятся под русскими заголовками.
- Сторонний код, который сам пишет напрямую в console/process.stdout, не становится автоматически клиентом логгера. Для Chef plugins требуется context.logger, для Rsbuild plugins — api.logger.

Проверки: уровни, потоки, многострочный вывод, отсутствие ANSI в pipe, debug, локализация CLI, successful/failed build и dev через интеграцию.

## Формат окружения и HTTP

При `NODE_ENV=production` стандартный логгер пишет NDJSON: каждое событие —
одна JSON-строка без ANSI и текстового префикса. Ниже JSON разложен по строкам
только для читаемости примера. Это относится также к build,
если NODE_ENV задан явно; help/version остаются обычным текстом. `--mode`
не заменяет NODE_ENV. В development и без NODE_ENV сохраняется прежний формат.
Один собранный standalone переключает формат при запуске, пересборка не нужна.

```json
{
  "@timestamp": "2026-12-03T12:00:00.000Z",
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

HTTP dev/preview/standalone логирует готовность ответа: метод, pathname без
query, фактический статус, request ID и длительность. `event.duration` —
наносекунды по [ECS](https://www.elastic.co/docs/reference/ecs/ecs-event).
Длительность не включает передачу тела клиенту; SSE/скачивания не буферизуются.
Успех/redirect — INFO, 4xx — WARN, 5xx — ERROR. Health тоже попадает в access log.
У WebSocket записывается handshake (101), не отдельные сообщения.

`X-Request-ID` длиной 1–128 из букв ASCII, цифр, `.`, `_`, `-` сохраняется;
иначе Chef генерирует UUID. ID возвращается в HTTP-ответе и передаётся backend.
Ошибки прокси используют тот же ID. Заголовки, Cookie, Authorization, тела,
query и env автоматически в access log не включаются. Значения URL path и
явно переданные приложением сообщения/ошибки остаются ответственностью приложения.

```ts
context.logger.error("Не удалось обработать заказ", {
  error: new Error("Сервис недоступен"),
  "event.action": "order_failed",
});
```

Второй аргумент методов Logger — необязательные плоские `LogFields`.
В production Error раскрывается в `error.type`, `error.message`,
`error.stack_trace` с цепочкой cause. Произвольные свойства Error не дампятся.
Ошибки схемы/парсинга Elysia записываются
без исходного текста и stack: они могут содержать проверяемое тело, query или headers.
Старые реализации Logger с одним аргументом сохраняют совместимость, но могут
игнорировать поля. Пользовательский logger отвечает за собственный формат.

Для контейнера достаточно задать `NODE_ENV=production` и собирать stdout/stderr
обычным агентом логов. Chef не требует подключения к Elasticsearch; pod/container
метаданные добавляет агент. INFO/SUCCESS/DEBUG идут в stdout, WARN/ERROR — в stderr.

Rsbuild logLevel продолжает фильтровать сборочные сообщения и сводки. Уровень
silent отключает runtime-логи, error оставляет ошибки, warn — ошибки
и предупреждения. Уровень сохраняется в артефакте для preview/standalone.
Произвольные native `serve.routes`/`serve.error` обходят
Elysia middleware: для них нужно своё логирование через context.logger.
Обычные маршруты Elysia, ранние ответы, SPA/assets, прокси и health покрыты Chef.

## Реализация

- `packages/core/src/logger.ts`: Logger/ChefLogger, Consola reporter, scope, stdout/stderr и цвет.
- `packages/cli/src/application/localization.ts`: русские заголовки справки и ошибки Commander.
- `packages/cli/src/configuration/validation.ts`: локальный русский error map Zod без глобального изменения библиотеки.
- `packages/plugin-rsbuild/src/logging.ts`: instance-local logger, шаблоны служебных сообщений, URL, сводка файлов и инфраструктурный console.

Формат diagnostics сохраняет строки исходника и указатели ошибок. logLevel применяется также к собственным сводкам. Проверено 50 unit/integration и 2 Chromium tests в составе pnpm check, плюс установка четырёх tarballs. Проверка Windows — через добавленный CI, локального подтверждения пока нет.

## Сводки команд

Build/dev/preview и standalone-сервер используют общий компактный заголовок
`Micro Chef · v<версия>` с названием команды. Версия встроена из package.json
пакета соответствующего релиза; `chef --version` также читает версию пакета.
Help/version не получают дополнительного заголовка.

Сводка показывает приложение, mode, target, basePath и каталог сборки или адрес
сервера. Dev сохраняет локальные/сетевые адреса Rsbuild, добавляет basePath и HMR;
заголовок готовности появляется один раз после успешного запуска провайдера.
Внешний путь при CHEF_DEPLOYMENT_PREFIX/CHEF_APP_PREFIX подписан отдельно:
локальные пути таблиц относятся к серверу после снятия ingress-префиксов.

Backend-прокси показывают from → to и HTTP/WS. Для каждого remote отдельно
показаны GET/HEAD ресурсы, API/WS и публичный dev-путь, если они включены.
Политика Cookie/Authorization подписана отдельно для ресурсов и API.
Прямые remotes показывают entry; в preview/start относительный entry учитывает
префикс стенда по тому же правилу, что браузерный runtime. Доступность upstream
не проверяется и не обозначается как успешное соединение.

Build помечает прокси как настройки будущего запуска и выводит общий SUCCESS
только после успешной сборки клиента и сервера. Сводка файлов клиента остаётся
отдельной. Preview/start используют настройки готового артефакта, а не текущую
конфигурацию, с фактическими overrides host/port.

Таблицы без рамок используют cli-table3 0.6.5. В узком TTY маршруты выводятся
вертикальными записями, сохраняя длинные URL целиком. Userinfo, query и fragment
URL скрываются; server.options, headers, attributes и значения env не выводятся.
Сохраняются logLevel и отсутствие ANSI в pipe/CI/NO_COLOR. На уровнях
silent/warn/error информационные сводки и заголовки не печатаются.
