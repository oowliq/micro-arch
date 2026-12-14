---
title: Префиксы и адрес приложения
description: basePath, CHEF_APP_PREFIX, CHEF_DEPLOYMENT_PREFIX, appUrl, deploymentPath и размещение за ingress или CDN.
sidebar:
  order: 2
---

Micro Chef разделяет внутренний mount сервера, внешний mount приложения и общий префикс окружения. Это позволяет одному production build работать в нескольких feature-окружениях, а remote — обращаться к собственному API внутри чужого host.

## Формула публичного адреса

```text
публичный mount = D + A + B

D = CHEF_DEPLOYMENT_PREFIX
A = CHEF_APP_PREFIX
B = basePath

ingress снимает D + A
Chef получает путь, начинающийся с B
```

| Часть | Назначение                                                            | Момент определения   |
| ----- | --------------------------------------------------------------------- | -------------------- |
| D     | Общий префикс стенда, например `/feature-42`                          | Запуск сервера       |
| A     | Внешний префикс приложения, например `/demo-catalog`                  | Запуск сервера       |
| B     | Mount static, пользовательских Elysia routes и служебных remote proxy | Build или запуск dev |

Все три по умолчанию пустые. Для env значение `/` также означает корень; завершающий слеш нормализуется, вложенные префиксы поддерживаются. Префиксы не содержат query, fragment, пробелов, обратных слешей и сегментов `.`/`..`. Сегмент `__chef` зарезервирован для служебных proxy и не может стать частью пользовательского mount или объявленного remote-адреса.

Env-префиксы при build не встраиваются в артефакт. При старте они проверяются до listen. Заголовки `Forwarded` и `X-Forwarded-*` не служат источником этих значений: задайте их явно.

## Ingress снимает путь приложения

Оставьте `basePath` пустым и `output.assetPrefix` равным `auto`:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  basePath: "",
  output: { assetPrefix: "auto" },
  server: { host: "0.0.0.0", port: 8080 },
});
```

Окружение запуска:

```dotenv
CHEF_DEPLOYMENT_PREFIX=/feature-42
CHEF_APP_PREFIX=/demo-catalog
```

Маршрутизация:

```text
браузер: /feature-42/demo-catalog/api/items
ingress: снимает /feature-42/demo-catalog
Chef:    /api/items
```

Маршрут в `chef.server.ts` объявляется как `/api/items`, backend — с `from: "/api"`. Локально без ingress env-префиксы не нужны. Нельзя просто задать эти env при прямом обращении к Chef и ожидать, что он начнёт принимать внешний путь: снятие D+A выполняет внешний роутер.

## Ingress сохраняет путь приложения

Задайте `basePath: "/demo-catalog"`, оставьте A пустым. Для feature-окружения задайте D:

```text
браузер: /feature-42/demo-catalog/api/items
ingress: снимает /feature-42
Chef:    /demo-catalog/api/items
```

Elysia route всё ещё пишется `/api/items`: Chef добавляет B. У backend `from` остаётся абсолютным внутренним путём, поэтому для того же API требуется `/demo-catalog/api`.

A и B разрешено сочетать, если внешнее приложение действительно имеет два разных уровня mount. Не дублируйте один снимаемый ingress-префикс в обоих полях: это создаст повторение в публичном адресе. В обоих вариантах health-проверки самого сервера остаются на `/health*`.

## Совместимость со старым Micro Arch

В HTML Chef автоматически задаёт `window.__MAIN_MFE_BASE_PATH` до запуска
скриптов приложения. Значение — общий префикс стенда `CHEF_DEPLOYMENT_PREFIX`
(D), без завершающего слеша; для корня — `/`. A и B в него не входят.

Например, при D=`/feature-42`, A=`/demo-shell`, B=`""` старый код увидит
`/feature-42` и сможет добавить собственный `/demo-layout`. Вложенный маршрут
страницы не меняет этот путь. Все remotes читают то же значение и не перезаписывают его.

Это контракт совместимости. Для собственного API используйте `appUrl`,
для соседнего приложения внутри стенда — `deploymentPath`, который продолжает
читать Chef meta. Исправление 2026-12-09 заменяет прежнее значение D+A+B на D:
для перехода пересоберите и разверните host с обновлённым Chef. Старые remotes
пересобирать не требуется.

Поддерживаются dev, preview и standalone. Внешний синхронный bootstrap
загружается с origin HTML под mount host даже при CDN; ослаблять CSP или
вставлять inline JavaScript не требуется. При самостоятельном static hosting
добавьте D+A к URL bootstrap, а в атрибут `data-chef-main-mfe-base-path`
запишите D (либо `/` для корня).
Без генерации HTML bootstrap не добавляется.

## `appUrl`: собственный сервер компиляции

```ts
import { appUrl } from "@micro-chef/runtime";

export async function loadItems() {
  const response = await fetch(appUrl("/api/items?limit=20"));

  if (!response.ok) {
    throw new Error("Не удалось загрузить каталог");
  }

  return response.json();
}
```

Helper возвращает абсолютный HTTP(S) URL. Вход — путь приложения от `/`; query, fragment и завершающий слеш сохраняются. Абсолютный внешний URL, относительный путь `api/items`, `//host/path`, dot-segments и обратные слеши отклоняются. Для стороннего API используйте его URL напрямую.

По умолчанию источник адреса — publicPath собственной компиляции. Это не текущий URL страницы и не mount host. Если host вызывает экспортированную remote-функцию, внутри неё `appUrl` использует адрес remote. Работают вложенная SPA-страница, remote без собственного HTML и отдельные копии runtime.

Исключение для совместимости: старый локальный Micro Arch host с
`window.__MAIN_MFE_BASE_PATH` направляет API нового remote через свой dev-прокси.
На `localhost`, `127.0.0.1` и `[::1]` при отсутствии Chef meta/bootstrap адрес
remote с другого origin становится `origin страницы + legacy-префикс + mount remote`.
Например, `/demo-shell` и remote под `/demo-layout` дают
`http://localhost:3050/demo-shell/demo-layout/api/events`.
Это действует и для WebSocket после смены протокола на `ws:`/`wss:`;
браузер отправляет локальную cookie, а существующий прокси host передаёт её upstream.

Явный `server.publicUrl`, уже локальные адреса и загрузка ресурсов сохраняют
прежнее поведение. На нелокальных доменах и в новом Chef host переключения нет.
Нужно обновить Chef/runtime и пересобрать новый remote; старый host и вызовы
`appUrl` менять не требуется. Нестандартные локальные DNS-имена автоматически
не распознаются.

`@micro-chef/runtime` нельзя добавлять в `federation.shared`, включая нативный override MF: каждой компиляции нужен собственный publicPath и runtime config.

## CDN и `server.publicUrl`

Если assets находятся на отдельном адресе или `assetPrefix` не равен `auto`, задайте адрес сервера явно:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  server: {
    publicUrl: "https://apps.example.com/demo-catalog",
  },
  output: {
    assetPrefix: "https://cdn.example.com/catalog/",
  },
});
```

Без `server.publicUrl` вызов `appUrl` выдаёт ошибку до отправки API-запроса на CDN. Проверяется конечный publicPath, в том числе после native overrides. `publicUrl` определяет клиентский адрес, а не listener и не rewrite сервера.

Абсолютный publicUrl не дополняется D/A/B. Root-relative значение, например `/demo-catalog`, использует origin страницы и D из Chef HTML. Оно уже содержит mount приложения: A и B к нему повторно не добавляются. Нельзя задавать credentials, query или fragment.

Для cross-origin API настройте CORS пользовательских обработчиков и CSP host. Rsbuild CORS frontend не заменяет эти настройки. При CDN runtime config продолжает требовать подготовленных сервером JS; загрузка сырого output не выполняет подстановки.

## `deploymentPath`: адрес внутри стенда

```ts
import { deploymentPath } from "@micro-chef/runtime";

const helpPage = deploymentPath("/demo-help/articles/start");
```

Этот helper добавляет только D и возвращает путь, не абсолютный URL. Он подходит для явно известного соседнего приложения. Он не вычисляет mount текущего приложения и не заменяет `appUrl` для собственного API.

D читается из `<meta name="chef-deployment-prefix" content="…">` в HTML главного приложения. Значение неизменно на время жизни страницы и общее для отдельных копий runtime в remotes. Без meta или его `content` используется корень `/`, как при пустом значении; некорректный явно заданный префикс остаётся ошибкой. Автоматический `appUrl` и `getRuntimeConfig` от собственной компиляции meta не требуют. Для root-relative `server.publicUrl` без meta также используется корневой стенд.

Стандартный MF runtime добавляет D к root-relative manifest entry, включая вложенные remotes. Абсолютный entry не изменяется. Поэтому feature-host может намеренно загрузить remote обычного окружения, а API этого remote останется на его обычном адресе. Автоматического fallback с feature-окружения на основное нет.

## HTML, HMR и proxy remotes

На старте Chef добавляет D+A только к помеченным им скриптам и stylesheet/preload ссылкам текущей компиляции при автоматическом asset prefix. Авторские root-relative ссылки, внешние assets и CDN автоматически не переписываются. Преобразованный HTML выдаётся с `no-store`; исходные файлы output не меняются. Meta bootstrap не требует inline JavaScript.

Для dev за reverse proxy может понадобиться явный публичный host/port HMR в `rsbuild.configure` → `dev.client`. Chef согласует внешний и внутренний HMR-путь, а ingress должен передавать WebSocket upgrade. Общая проверка Host/Origin внешнего dev-сервера остаётся открытым вопросом проекта; dev не следует считать готовым production perimeter.

В dev сервер объявленного remote проксируется автоматически. `appUrl` переводит адрес ресурсов `.../__chef/apps/<name>/assets/` в серверный адрес `.../__chef/apps/<name>/server/`. В `build --proxy-remotes` ресурсный транспорт по умолчанию readonly; для API нужен явный `serverProxy`. Cookie Path/Domain и Location не переписываются. Полный контракт — в [proxy remotes](../../federation/proxy/).

Контракт helpers предназначен для браузерной компиляции Chef. SSR и workers не входят в заявленный сценарий. Смена окружения требует новой загрузки страницы, а изменение startup-префиксов — перезапуска сервера.
