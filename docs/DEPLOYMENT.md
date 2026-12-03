# Feature deploy без пересборки

Один build можно обслуживать в корне сайта и под префиксом окружения.
Например, `/feature-42/demo-layout` и `/feature-42/demo-profile` используют
те же JS/CSS/manifest, что `/demo-layout` и `/demo-profile` обычного стенда.

## Настройка окружения

В окружении **запуска** `chef dev`, `chef preview` или standalone задайте:

```text
CHEF_DEPLOYMENT_PREFIX=/feature-42
```

Для обычного стенда оставьте переменную пустой или не задавайте её. `/` также
означает корень. Завершающий слеш удаляется; вложенные префиксы вроде
`/team/feature-42` поддерживаются. Значение проверяется до запуска сервера.
Не передавайте префикс через `PUBLIC_*`: такие значения фиксируются при build.
Значение `CHEF_DEPLOYMENT_PREFIX` при `chef build` не встраивается в артефакт.

В конфигурации сохраняются пути внутри окружения:

```ts
export default defineConfig({
  app: { scope: "demo", name: "layout" },
  basePath: "/demo-layout",
  backends: [{ from: "/demo-layout/api", to: "http://layout-backend:8080" }],
  federation: { remotes: ["@demo/profile"] },
});
```

Префикс не добавляется в `basePath` или `backends.from` вручную.

## Запросы из любого микрофронтенда

Приложение объявляет `@micro-chef/runtime` своей зависимостью и использует:

```ts
import { deploymentPath } from "@micro-chef/runtime";

const apiBaseUrl = deploymentPath("/demo-layout/api");

export function getMenu() {
  return fetch(`${apiBaseUrl}/menu`);
}
```

При префиксе `/feature-42` это запрос `/feature-42/demo-layout/api/menu`.
В корне — `/demo-layout/api/menu`. Query, fragment и завершающий слеш
сохраняются. Helper принимает только логический путь от `/`, без префикса
стенда. Относительные пути, абсолютные URL, dot-segments и backslash
отклоняются. Для внешнего API используйте его абсолютный URL напрямую.

Аналогично можно подготовить URL для WebSocket, ссылку или путь к public asset.
Helper возвращает путь, а не полный `ws:`/`wss:` URL. Для роутера подключите
полученный базовый путь в приложении с учётом места его монтирования.
Обычные fetch, ссылки, CSS `url(/...)` и сторонние HTTP-клиенты автоматически
не переписываются. Импортированные сборщиком assets и чанки используют
стандартный `assetPrefix: "auto"`; собственные overrides требуют настройки
самим приложением.

Генерация OpenAPI для этого механизма не нужна. Контракт существующего
опционального OpenAPI-плагина не изменён.

## Контекст страницы и remotes без HTML

Chef добавляет в HTML служебный meta-тег и подставляет префикс при выдаче:

```html
<meta name="chef-deployment-prefix" content="/feature-42" />
```

Пакет runtime читает его при первом использовании и сохраняет неизменяемое
значение в общем контексте страницы. Отдельно собранные копии runtime в host,
layout и вложенных remotes используют одно значение; `federation.shared`
для runtime не требуется. Remote не загружает собственный HTML и не
перезаписывает контекст host. Для смены окружения нужна новая страница.

Стандартный MF-плагин автоматически дополняет root-relative manifest entries
перед их регистрацией. Это действует и на вложенные remotes, и на локальные
маршруты прокси `--proxy-remotes`. Явные абсолютные entries остаются внешними
адресами без изменения. Автоматического fallback на обычный стенд нет.

В HTML Chef дополняет локальные root-relative `script[src]` и `link[href]`.
Внешние абсолютные и protocol-relative assets сохраняются. Feature HTML
выдаётся с `Cache-Control: no-store`; статические файлы на диске не меняются.
Meta bootstrap не требует inline JavaScript или ослабления CSP.

Без meta-тега helper выдаёт ошибку, а не отправляет запрос в корень сайта.
Вне документа браузера (SSR, worker) этот контракт не применяется.
При самостоятельной раздаче статики хостинг должен подготовить этот meta-тег
и публичные URL HTML до запуска приложения. Подстановка только meta недостаточна
для стартовых скриптов/CSS, если они всё ещё ссылаются на корень обычного стенда.

## Контракт внешнего роутера

Внешний роутер выбирает окружение по префиксу и снимает **только префикс стенда**:

```text
/feature-42/demo-layout/api/menu
  → сервер layout нужного окружения: /demo-layout/api/menu
  → backend: /menu
```

Chef обслуживает внутренние пути без `/feature-42`. Префикс из env влияет
на выдаваемые браузеру URL и bootstrap, а не переносит внутренние маршруты.
Внешний роутер аналогично направляет HTML, manifest, JS/CSS, public assets
и WebSocket upgrade. Каждый сервер Chef получает одинаковый публичный
префикс своего окружения. Forwarding headers не служат источником префикса.

Для dev за обратным прокси настройте публичные host/port HMR через
`rsbuild.configure` → `dev.client`, как обычно. Chef добавляет deployment-префикс
к клиентскому HMR-пути и согласует его с внутренним WebSocket-мостом.

`backends.to` по-прежнему фиксируется при сборке. Для переносимости используйте
одинаковые service DNS внутри namespace каждого окружения. Динамическая замена
внутренних backend-адресов не входит в этот механизм. Backend redirects,
Cookie Path/Domain и прикладные абсолютные URL должны учитывать публичный
адрес окружения; Chef не переписывает их автоматически.
