---
title: Backend-прокси
description: Маршрутизация HTTP и WebSocket к backend, потоковые тела, таймауты и границы передачи credentials.
sidebar:
  order: 2
---

Массив `backends` описывает маршруты от публичного сервера Chef к HTTP или WebSocket upstream. Прокси работают в dev, preview и standalone. По умолчанию массив пуст: Chef не обнаруживает backend автоматически.

## Полный пример

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  dev: { host: "127.0.0.1", port: 3000 },
  server: { host: "0.0.0.0", port: 8080 },
  backends: [
    { from: "/api", to: "http://127.0.0.1:9000/v1" },
    { from: "/reports", to: "https://reports.example.com" },
  ],
});
```

| Входящий запрос     | Запрос к upstream                       |
| ------------------- | --------------------------------------- |
| `/api`              | `http://127.0.0.1:9000/v1`              |
| `/api/`             | `http://127.0.0.1:9000/v1/`             |
| `/api/items?page=2` | `http://127.0.0.1:9000/v1/items?page=2` |
| `/reports/export`   | `https://reports.example.com/export`    |
| `/apiary`           | Не совпадает с `/api`                   |

`from` — абсолютный внутренний путь без query, fragment, шаблонов и переходов `..`. Завершающий слеш нормализуется, поэтому `/api/` и `/api` нельзя объявить двумя разными backend. Поддерживаются обычные сегменты из букв ASCII, цифр, `_`, `-` и точек между частями имени. При вложенных префиксах побеждает наиболее длинный.

`to` проверяется только на тип string и сохраняется буквально. Суффикс и query добавляются напрямую; Chef не нормализует URL и не исправляет завершающий `/`. Например, `to: "http://service/v1/"` вместе с суффиксом `/items` образует двойной слеш. Укажите полный адрес нужного upstream и проверьте его поведение.

## `basePath` и порядок маршрутов

`backends.from` не получает `basePath` автоматически. Если приложение имеет `basePath: "/catalog"` и фронтенд вызывает `appUrl("/api/items")`, объявите backend с `from: "/catalog/api"`:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  basePath: "/catalog",
  backends: [{ from: "/catalog/api", to: "http://catalog-api:9000/v1" }],
});
```

Внешние `CHEF_DEPLOYMENT_PREFIX` и `CHEF_APP_PREFIX` снимаются ingress до Chef и также не добавляются к `from`. Для strip ingress с пустым `basePath` достаточно `/api`.

Явные маршруты из `chef.server.ts` обрабатываются раньше backend. Среди встроенных fallback сначала проверяются служебные server/resource proxy remotes, затем backends. В dev автоматические публичные пути remotes идут после backend; frontend — последним. Health-пути зарезервированы отдельно.

`from: "/"` перехватывает все оставшиеся запросы, включая frontend assets. Это полезно только при намеренном проксировании всего пространства. Backend-404 возвращается клиенту как 404 и никогда не подменяется SPA HTML.

## Данные запроса и ответа

HTTP-прокси сохраняет метод, query и сырое тело. Cookie, Authorization и пользовательские заголовки передаются backend. Host создаётся для upstream; hop-by-hop поля, включая перечисленные в `Connection`, удаляются. Транспорт не разбирает JSON и не сериализует тело заново.

Ответ сохраняет статус, потоковое тело, cookies и исходное Content-Encoding. Редиректы не исполняются сервером: 3xx возвращается браузеру. `Location`, `Set-Cookie Path/Domain`, абсолютные ссылки в JSON и HTML не переписываются. Upstream должен знать свой публичный путь либо прикладной слой должен формировать корректные значения.

`backends[].headers` задаёт **заголовки ответа клиенту**, а не заголовки запроса к upstream:

```ts
backends: [
  {
    from: "/api",
    to: "http://catalog-api:9000",
    headers: {
      "X-Service": "catalog-api",
      "X-Upstream-Debug": null,
    },
    attributes: { category: "catalog" },
  },
],
```

`attributes` — строковые метаданные для пользовательской обработки конфигурации; встроенный транспорт не превращает их в headers, авторизацию или параметры запроса. Для изменения адресов и метаданных используйте [трансформеры](../../reference/transformers/). Детальный приоритет headers описан [отдельно](../headers-security/).

## Streaming и таймауты

Тело запроса и ответа передаётся потоком без накопления полного содержимого. Это позволяет проксировать загрузки, скачивания и SSE. Chef не включает кеш API и не сжимает/распаковывает backend-ответы; Cache-Control остаётся политикой upstream с учётом явных декларативных headers.

До получения заголовков upstream действует таймаут 30 секунд. После получения заголовков таймер снимается: он не ограничивает продолжительность SSE или скачивания. Для HTTP-запроса, выбранного API-прокси, отключается idle timeout Bun. Отключение клиента отменяет запрос upstream.

| Событие                     | Результат                                            |
| --------------------------- | ---------------------------------------------------- |
| Upstream вернул HTTP-статус | Этот статус передаётся клиенту                       |
| Ошибка соединения или fetch | `502 Backend недоступен`                             |
| 30 секунд до заголовков     | `504 Превышено время ожидания backend`               |
| Клиент отменил запрос       | Внутренний ответ 499; клиент уже может быть отключён |

Ошибки прокси используют `Cache-Control: no-store`; в сообщение клиенту не включаются адрес upstream и тело запроса. Access log и proxy error связаны одним request ID.

API-прокси выставляет `X-Accel-Buffering: no`, даже если upstream прислал `yes`. Это не заменяет настройку ingress: внешняя система может продолжать буферизовать request body или игнорировать этот заголовок. Если нужен streaming upload, отдельно проверьте отключение буферизации запросов на внешнем reverse proxy. Параметры ingress Chef не изменяет.

## WebSocket

Те же `from` и `to` поддерживают WebSocket без отдельного флага. При upgrade схема `http:` меняется на `ws:`, `https:` — на `wss:`. Для исключительно WebSocket upstream можно задать `ws://` или `wss://`.

Браузерный клиент с учётом собственного mount:

```ts
import { appUrl } from "@micro-chef/runtime";

const url = new URL(appUrl("/api/events"));
url.protocol = url.protocol === "https:" ? "wss:" : "ws:";

const socket = new WebSocket(url, ["events-v1"]);
socket.addEventListener("message", (event) => {
  document.querySelector("#latest-event")?.replaceChildren(String(event.data));
});
```

При `from: "/api"` и `to: "http://127.0.0.1:9000/v1"` upstream получит `/v1/events`. Query и правило самого длинного префикса сохраняются. Явные Elysia WebSocket-маршруты и локальный HMR имеют приоритет.

Cookie, Authorization, Origin и пользовательские request headers передаются. Handshake выполняется новым соединением: Host, ключи и прочие служебные поля генерируются заново. Upstream выбирает subprotocol, а выбранное значение возвращается клиенту. Дополнительные заголовки upstream handshake, включая Set-Cookie, не копируются.

Upgrade клиенту завершается после подключения upstream. Ошибка handshake даёт 502, ожидание подключения больше 30 секунд — 504. Таймаут не ограничивает жизнь открытого WebSocket. Текст, включая пустые строки и JSON, и бинарные сообщения пересылаются без преобразования. Служебные close-коды нормализуются: 1005 превращается в 1000, 1006/1015 — в 1011. Ping/pong и compression обслуживаются отдельно на каждой стороне: это relay сообщений.

Очереди ограничены 1 МиБ на направление; переполнение прерывает соединение. Остановка сервера закрывает открытые и ожидающие подключения. Поведение обычного HTTP-ответа и успешного WebSocket upgrade различается: декларативные response headers не применяются к успешному upgrade.

## Build-time адреса

Production использует `backends`, сохранённые после трансформаций при build. Если `to` вычисляется из `process.env.BACKEND_URL`, переменная нужна при сборке. Изменение этой env при standalone-запуске не перенаправит proxy.

Для переносимого образа подходят одинаковые service DNS в окружениях либо собственная runtime-логика сервера. `runtimeConfig` публикует строки браузеру и не изменяет backend mappings. `--target kubernetes` предоставляет контекст трансформерам, но сам не создаёт кластер, DNS или маршруты.

Dev автоматически разрешает серверный транспорт объявленных remotes. Для API через `appUrl` в сборке нужны `--proxy-remotes` и явный `serverProxy`. В preview прямые запросы ко всему пути remote, например `/demo-layout/*`, работают и без `serverProxy`, по умолчанию с credentials, как в dev. См. [проксирование микрофронтендов](../../federation/proxy/).
