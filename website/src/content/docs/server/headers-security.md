---
title: Заголовки и CSP
description: Общие и backend-заголовки, наследование, удаление, приоритеты ответа и управляемая Content Security Policy.
sidebar:
  order: 3
---

`server.headers` описывает общую политику HTTP-ответов в dev, preview и standalone. Политика применяется к готовому ответу, включая ранние ответы и ошибки. Для заголовков, которые зависят от содержимого конкретного ответа, используйте [серверный модуль](../modules/).

## Общая политика и backend-переопределения

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  server: {
    headers: {
      "Timing-Allow-Origin": {
        value: "https://portal.example.com",
        inherit: true,
      },
      "X-Frontend": { value: "catalog", inherit: false },
      "X-Upstream-Debug": { value: null, inherit: true },
    },
  },
  backends: [
    {
      from: "/api",
      to: "https://api.example.com",
      headers: {
        "Timing-Allow-Origin": "https://client.example.com",
        "X-Backend": "catalog-api",
      },
    },
  ],
});
```

У каждого общего заголовка обязательны `value` и `inherit`. `value` — строка или `null`; `inherit` — признак применения к ответам **объявленных элементов `backends`**.

Frontend и пользовательские маршруты получат общий `Timing-Allow-Origin` и `X-Frontend`, а `X-Upstream-Debug` будет удалён. Ответ настоящего `/api` proxy получит backend-значение `Timing-Allow-Origin` и `X-Backend`, удаление debug-заголовка тоже унаследуется.

`inherit: false` не удаляет одноимённый заголовок, который уже прислал upstream. Он лишь исключает общую операцию из набора backend. Сам backend может задать это имя в собственном `headers`. Health и автоматические proxy remotes получают общий набор: флаг относится только к массиву `backends`.

Выбор backend-набора зависит от фактического выполнения прокси. Если собственный Elysia handler обработал `/api/local`, он получает общие headers, даже когда его путь начинается с backend-префикса.

## Приоритеты

Для обычного ответа порядок следующий:

```text
ответ handler/upstream и пользовательские middleware
  → request ID для логирования и ответа
  → выбранные server.headers
  → backends[].headers, если реально выбран backend
  → управляемая CSP
```

Общие и backend-операции фактически объединяются до применения: backend имеет последнее слово для совпадающего имени. Управляемая CSP добавляется отдельно после этого слоя. Нативные frontend-заголовки из `rsbuild.configure` сохраняют свою область действия, а декларативная политика имеет над ними приоритет.

Cookies, HTTP-статус и потоковое тело не пересобираются ради добавления заголовков. Правила действуют также на 4xx/5xx, proxy-ошибки 502/504 и health. Успешный WebSocket upgrade проходит без декорирования HTTP-ответа.

При композиции пресетов `server.headers` заменяется целиком; `{}` очищает унаследованный словарь. Это не связано с `inherit`: наследование конфигурации и наследование заголовков ответами backend — разные операции. Массив `backends` тоже заменяется целиком. Production сохраняет результат при build, поэтому изменение политики требует новой сборки.

## Удаление и особые заголовки

`null` — явная операция удаления, а не отсутствие настройки:

```ts
server: {
  headers: {
    "X-Content-Type-Options": { value: null, inherit: false },
    "ETag": { value: null, inherit: false },
    "Last-Modified": { value: null, inherit: false },
    "X-Request-ID": { value: null, inherit: true },
  },
},
```

Удаление поддерживает встроенные defaults. Удалённые frontend-валидаторы не используются для условного 304; соответствующий `If-Range` не приводит к частичному ответу по удалённому валидатору. У backend удаление заголовка ответа не меняет решение upstream, уже обработавшего условный запрос.

Существующий `Cache-Control: no-store` защищён от строковой замены. Например, общий `immutable` не делает runtime JS, преобразованный HTML или health кешируемыми. Явный `Cache-Control: null` удаляет даже `no-store`; применяйте его только при осознанном управлении кешем. После удаления `no-store` runtime-ресурс всё равно не приобретает автоматически корректные валидаторы.

`X-Request-ID: null` скрывает ID из ответа клиенту, сохраняя внутренний ID access log и передачу ID upstream. Строковый постоянный ID запрещён: он нарушил бы идентификацию запросов.

`Vary` объединяется с уже существующими полями без повторов, включая `Accept-Encoding` и `Origin`. Wildcard `*` сохраняется. `Vary: null` запрещён, поскольку удаление скрывает зависимость представления от запроса.

Нельзя задавать через эти словари транспортные поля: `Content-Type`, `Content-Length`, `Content-Encoding`, `Content-Range`, `Accept-Ranges`, `Connection`, `Keep-Alive`, `Proxy-Connection`, `Transfer-Encoding`, `TE`, `Trailer`, `Upgrade`. Изменяйте соответствующее представление и сам Response в серверном коде. Общие `ETag` и `Last-Modified` разрешено только удалять; подменять вычисляемый для разных файлов валидатор строковой константой нельзя.

Имена сравниваются без учёта регистра. Два варианта одного имени в словаре, неверное HTTP-имя, переводы строк и управляющие символы в значении вызывают ошибку валидации. Значения должны соответствовать допустимому диапазону HTTP-заголовков, включая Latin-1; произвольная Unicode-строка не принимается.

## Включение CSP

По умолчанию управляемая CSP не включена. `security.csp: true` добавляет базовую политику, `false` отключает её. Объект позволяет переопределить директивы и включить report-only:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  security: {
    csp: {
      reportOnly: false,
      directives: {
        scriptSrc: ["'self'", "https://assets.example.com"],
        connectSrc: ["'self'", "https://api.example.com"],
        imgSrc: ["'self'", "data:"],
      },
    },
  },
});
```

Объект не заменяет весь набор defaults: указанные директивы заменяют соответствующие значения. Базовые правила:

| Директива                                                                | Значение     |
| ------------------------------------------------------------------------ | ------------ |
| `defaultSrc`                                                             | `["'none'"]` |
| `scriptSrc`, `styleSrc`, `imgSrc`, `fontSrc`, `connectSrc`, `formAction` | `["'self'"]` |
| `scriptSrcAttr`, `objectSrc`, `workerSrc`, `baseUri`, `frameAncestors`   | `["'none'"]` |

Дополнительно поддержаны `scriptSrcElem`, `styleSrcElem`, `styleSrcAttr`, `mediaSrc`, `childSrc`, `frameSrc` и boolean `upgradeInsecureRequests`. Неуказанные дополнительные директивы не выводятся. Пустой массив источников сериализуется как `'none'`; `'none'` нельзя смешивать с другими источниками. Источник должен быть непустым ASCII-значением без пробелов, запятых и `;`.

В dev defaults допускают inline styles для разработки и добавляют WebSocket URL HMR в `connect-src`. Эти исключения не попадают в production snapshot. Если переопределить соответствующую директиву явно, пользовательское значение заменит и dev-default: сохраните необходимые HMR-источники самостоятельно.

`reportOnly: true` выбирает `Content-Security-Policy-Report-Only`. Это режим наблюдения браузера; Chef не создаёт endpoint сбора отчётов. Политики, уже находящиеся в Response, сохраняются, общая политика добавляется без дублирования. Несколько политик не являются способом ослабить друг друга: проверяйте итоговые ограничения в браузере.

Попытка удалить управляемый CSP через `server.headers` или backend headers вызывает ошибку. Для отключения используйте `security.csp: false`. Настройка CSP не заменяет CORS API и не выдаёт браузеру права на недоступный upstream.

## Граница Elysia

Полное покрытие готовых ответов основано на `Elysia.wrap` закреплённой версии. При включённых декларативных headers или CSP запрещены `aot: false`, `ELYSIA_AOT=false`, пользовательские `serve.routes` и `serve.error`: эти пути не дают одинакового охвата ответов. Используйте Elysia routes и `onError`. Встроенные health checks добавляются отдельно и сохраняют общие headers, CSP и логирование.

Обёртка отключает нативную оптимизацию литеральных Elysia-маршрутов, поэтому не следует рассчитывать на автоматически вычисленный Bun ETag для такого маршрута. Собственный `ETag` и условный ответ реализуйте явно. Frontend-handler Chef имеет независимый контракт [кеширования и диапазонов](../http/).
