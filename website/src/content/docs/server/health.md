---
title: Health checks и остановка
description: Встроенные startup, liveness и readiness, их область действия и бюджеты graceful shutdown.
sidebar:
  order: 5
---

Стандартный Elysia-провайдер автоматически создаёт четыре health endpoint в dev, preview и standalone. Они не требуют серверного модуля и не зависят от `--target`.

| Endpoint            | Условие успешного ответа            |
| ------------------- | ----------------------------------- |
| `/health/liveness`  | Сервер способен обработать запрос   |
| `/health/startup`   | Первичная подготовка завершена      |
| `/health/readiness` | Сервер запущен и не начал остановку |
| `/health`           | Алиас readiness                     |

## HTTP-контракт

GET возвращает 200 или 503 с небольшим JSON:

```json
{ "status": "ok" }
```

```json
{ "status": "unavailable" }
```

HEAD возвращает тот же статус без тела. Другие зарегистрированные методы POST, PUT, PATCH, DELETE и OPTIONS получают 405 и `Allow: GET, HEAD`. Вариант пути с завершающим `/` также обслуживается.

Health-ответы имеют `Content-Type: application/json` и `Cache-Control: no-store`. Общие декларативные headers и включённая CSP применяются, создаётся request ID, запрос попадает в access log. Значения env, адреса зависимостей и подробности исключений не раскрываются.

Пользовательский `Cache-Control` строкой не заменяет `no-store`. Его можно удалить явным `null`, как и для других ответов, но для проверок состояния обычно нужен свежий ответ сервера.

## Пути всегда от корня сервера

Health endpoints зарезервированы и обрабатываются до пользовательских маршрутов, backend-прокси и SPA. Они обходят пользовательские middleware и авторизацию. Даже `backends: [{ from: "/health", ... }]` не перенаправит встроенную проверку к upstream.

`basePath`, `CHEF_APP_PREFIX` и `CHEF_DEPLOYMENT_PREFIX` не переносят эти пути. При `basePath: "/catalog"` запрос к Pod выполняется на `/health/readiness`, не на `/catalog/health/readiness`. Внешнюю доступность и перенаправление проверок определяет ingress.

Собственный `/api/health` остаётся обычным маршрутом приложения: получает basePath, hooks и авторизацию. Его удобно использовать для прикладной диагностики, но он не меняет встроенную readiness Chef.

## Момент готовности

Production готовит приложение, runtime config и assets до открытия публичного порта. До listen проверка не получает JSON 503 — соединение ещё не устанавливается. После успешного listen сервер отмечается запущенным.

В dev отметка готовности ставится после `bridge.afterListen()` Rsbuild. Между открытием порта и завершением этого этапа startup/readiness могут возвращать 503. Последующие dev-пересборки не сбрасывают readiness.

Проверки не опрашивают backend или remotes, не проверяют авторизацию внешнего API, корректность HTML и загрузку браузерных чанков. Успешная readiness означает завершённую подготовку HTTP-сервера. Для оценки доступности всей пользовательской функции нужны отдельные проверки приложения.

## Пример Kubernetes probes

Ниже фрагмент контейнера Deployment, слушающего 8080. Значения периода и порогов — пример, который нужно согласовать со временем запуска конкретного приложения. Семантика настроек описана в [руководстве Kubernetes по probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/):

```yaml
ports:
  - name: http
    containerPort: 8080
startupProbe:
  httpGet:
    path: /health/startup
    port: http
  periodSeconds: 2
  failureThreshold: 30
livenessProbe:
  httpGet:
    path: /health/liveness
    port: http
  periodSeconds: 10
  failureThreshold: 3
readinessProbe:
  httpGet:
    path: /health/readiness
    port: http
  periodSeconds: 2
  failureThreshold: 1
```

В build-конфигурации сервер должен слушать доступный интерфейс, например `server: { host: "0.0.0.0", port: 8080 }`. `containerPort` не меняет сохранённый адрес Chef. Перед запуском нового образа проверьте реальные bind address и port.

## Graceful shutdown

При начале закрытия readiness становится неготовой, startup остаётся успешной. Пока listener ещё принимает запросы, readiness отвечает 503; после закрытия listener будет ошибка соединения. Отдельной фиксированной паузы на распространение readiness в ingress нет.

Уже начатым HTTP-запросам даётся до пяти секунд на завершение. После этого оставшиеся соединения, в том числе долгий SSE, закрываются принудительно. WebSocket начинают закрываться сразу с кодом 1001 и причиной остановки. Backend relay закрывает открытые и ожидающие подключения. Повторный `close()` ожидает то же завершение, а не создаёт второй lifecycle.

В dev дополнительно закрываются HMR upstream, внутренние HTTP-соединения и сервер моста. Командный lifecycle освобождает provider перед компилятором и выполняет остальные cleanup в обратном порядке регистрации.

CLI владеет сигналами для dev/preview; standalone entry обрабатывает SIGINT и SIGTERM самостоятельно. Внешний аварийный бюджет завершения — семь секунд. Повторный сигнал может прервать ожидание. Успешный cleanup при SIGINT/SIGTERM не означает, что процесс завершится с кодом 0: standalone использует 130 и 143 соответственно.

`terminationGracePeriodSeconds` развёртывания должен покрывать эти семь секунд и пользовательский `preStop`, если он есть. Время снятия Pod из маршрутизации согласуется на стороне развёртывания. Принудительное убийство процесса не гарантирует выполнение hooks и cleanup. Подтверждение поведения Windows требует Windows CI; локальный POSIX-прогон не доказывает обработку Windows console events.
