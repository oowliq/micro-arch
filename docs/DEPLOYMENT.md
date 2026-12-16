# Адрес приложения и feature deploy

Фронт обращается к собственному серверу одинаково локально, за ingress и в
feature-окружении. Remote использует адрес своей сборки, даже внутри другого
host, на вложенной странице и без собственного HTML:

```ts
import { appUrl } from "@micro-chef/runtime";

const response = await fetch(appUrl("/backend-env"));
```

В `chef.server.ts` маршрут объявляется как `/backend-env`.
`getRuntimeConfig()` читает настройки из JS собственной компиляции без запросов.
Импортированные assets и чанки сохраняют стандартный `assetPrefix: "auto"`.
Добавлять название приложения в каждый fetch или публиковать `PUBLIC_APP_PATH`
не требуется. `@micro-chef/runtime` нельзя добавлять в `federation.shared`:
каждой компиляции нужен собственный контекст адреса.

## Три части адреса

Публичный mount состоит из `D + A + B`:

| Настройка                    | Назначение                                                | Когда задаётся               |
| ---------------------------- | --------------------------------------------------------- | ---------------------------- |
| `CHEF_DEPLOYMENT_PREFIX` (D) | Общий префикс feature-стенда, например `/feature-42`      | При запуске сервера          |
| `CHEF_APP_PREFIX` (A)        | Внешний префикс конкретного приложения, снимаемый ingress | При запуске сервера          |
| `basePath` (B)               | Внутренний mount: static, Elysia и remote proxy           | При сборке, либо запуске dev |

Все три по умолчанию пустые. Для env `/` также означает корень; завершающий
слеш удаляется, вложенные префиксы поддерживаются. Значения проверяются до
запуска сервера. Env при `chef build` не встраиваются в артефакт.
Сегмент `__chef` зарезервирован: его нельзя использовать в B, A, D и адресах
объявленных remotes. Служебные proxy URL создаёт Chef. Это исключает совпадение
публичного mount обычного приложения с внутренним маршрутом прокси.

### Ingress снимает путь приложения

Оставьте `basePath: ""` и `output.assetPrefix: "auto"`. В runtime-stage Dockerfile
или env контейнера задайте:

```dockerfile
ENV CHEF_APP_PREFIX=/demo-shell
```

```text
/demo-shell/backend-env → Chef: /backend-env
```

Локально переменная не нужна. Для feature deploy тот же образ получает
дополнительно `CHEF_DEPLOYMENT_PREFIX=/feature-42`:

```text
/feature-42/demo-shell/backend-env → Chef: /backend-env
```

У соседнего layout свой `CHEF_APP_PREFIX=/demo-layout` и тот же D. Его manifest
находится по `/feature-42/demo-layout/mf-manifest.json`, без `/demo-shell`.

### Ingress сохраняет путь приложения

Задайте `basePath: "/demo-shell"`, оставьте A пустым:

```text
/feature-42/demo-shell/backend-env → Chef: /demo-shell/backend-env
```

Маршрут Elysia по-прежнему объявляется как `/backend-env`: Chef монтирует его
под B. При необходимости A и B можно сочетать: внешний роутер снимает D+A,
а B передаёт серверу. Не дублируйте один снимаемый префикс в A и B.

## Контракт appUrl

Helper возвращает абсолютный HTTP(S) URL. Вход — путь приложения от `/`,
например `/api/menu?q=1`. Query, fragment и завершающий слеш сохраняются.
Абсолютные URL, относительные пути, dot-segments и backslash отклоняются.
Для внешнего API используйте его URL напрямую. Для WebSocket можно создать
`new URL(appUrl("/events"))` и сменить протокол на `ws:` или `wss:`.

По умолчанию адрес берётся из publicPath собственной компиляции, а не из
текущего маршрута страницы. Это работает и для remote без HTML. При CDN или
любом неавтоматическом `assetPrefix` требуется явный mount сервера:

```ts
server: { publicUrl: "https://apps.example.com/demo-layout" },
output: { assetPrefix: "https://cdn.example.com/layout/" },
```

Без `server.publicUrl` resolver выдаёт ошибку до отправки API/config-запроса
на CDN. Проверяется конечный Rspack publicPath, включая нативные overrides.
Абсолютный `publicUrl` не изменяется. Значение от корня, например
`"/demo-layout"`, использует origin страницы и общий D из meta-контекста;
для него нужен Chef HTML host. Оно уже содержит mount приложения: A/B
дополнительно не добавляются. Нельзя задавать credentials, query или fragment.
Для прямого cross-origin API настройте CORS в своих обработчиках и CSP host;
настройка Rsbuild `server.cors.origin` обслуживает frontend/runtime-config.

## Адреса других приложений

`deploymentPath("/demo-layout/api")` остаётся helper для пути **внутри стенда**.
Он добавляет только D и возвращает путь, не абсолютный URL. Для собственного
API используйте `appUrl`; для обращения к явно известному соседнему приложению
подходит `deploymentPath`. Он не определяет mount текущего приложения.

Стандартный MF runtime добавляет D к root-relative manifest entries, включая
вложенные remotes. Абсолютный entry не изменяется: feature-host может загрузить
remote обычного стенда, и `appUrl` такого remote останется на обычном стенде.
Сам клиентский runtime не выполняет fallback на обычный стенд.
Для серверного выбора по 404 manifest доступен отдельный opt-in
[feature-прокси](FEATURE-PROXY.md). Его `/runtime` направляет same-origin
вложенные МФЕ через служебный путь точки входа; сервер выбирает feature/default.

Chef HTML содержит `<meta name="chef-deployment-prefix" content="…">` с D.
Контекст неизменяемый и общий для страницы; смена окружения требует новой
страницы. Без meta или его `content` используется корень `/`, как при пустом
значении. Некорректный явно заданный префикс остаётся ошибкой. Автоматический `appUrl`
и `getRuntimeConfig` от собственной компиляции meta не требуют.
SSR/worker не входят в этот браузерный контракт.

Это позволяет загружать новые remotes в старом host без Chef meta на корневом
стенде. Для применения fallback обновите Chef и пересоберите соответствующие
приложения: runtime входит в клиентский bundle.

## Совместимость со старым Micro Arch

Chef HTML автоматически выставляет `window.__MAIN_MFE_BASE_PATH` до запуска
скриптов приложения. Это **общий префикс стенда** из `CHEF_DEPLOYMENT_PREFIX`
(D), без завершающего слеша, либо `/` для корня. `CHEF_APP_PREFIX` (A) и
`basePath` (B) в значение не входят: старые remotes добавляют собственный mount.

| D             | A             | B             | `window.__MAIN_MFE_BASE_PATH` |
| ------------- | ------------- | ------------- | ----------------------------- |
| пусто         | пусто         | пусто         | `/`                           |
| пусто         | пусто         | `/demo-shell` | `/`                           |
| `/feature-42` | `/demo-shell` | пусто         | `/feature-42`                 |
| `/feature-42` | `/gateway`    | `/shell`      | `/feature-42`                 |

Вложенный URL страницы не меняет значение. Все remotes видят общий префикс
стенда; загрузка remote не заменяет его собственным путём. Для собственного
API используйте `appUrl`, а для пути внутри стенда — `deploymentPath`.
Последний продолжает читать Chef meta, не legacy-переменную.

Исправление 2026-12-09 заменяет прежнее значение D+A+B на D. Иначе старый
remote под `/demo-layout` внутри host `/demo-shell` ошибочно обращался бы
к `/demo-shell/demo-layout/...`. После обновления Chef пересоберите и
разверните host; пересборка старых remotes для этой поправки не требуется.

Совместимость работает в dev, preview и standalone, включая `federation: false`.
Bootstrap загружается с origin HTML по `<D+A+B>/__chef/main-mfe-base-path.js`,
даже если остальные assets находятся на CDN. Скрипт читает путь из атрибута
своего тега `data-chef-main-mfe-base-path`; CSP `script-src 'self'` достаточна,
inline JavaScript и nonce-placeholder не нужны.

При самостоятельной раздаче build без Chef-сервера исходный атрибут равен `/`.
Хостинг должен записать D (либо `/`) в `data-chef-main-mfe-base-path`, а к URL
bootstrap добавить D+A, как и к другим managed assets. Если генерация HTML
отключена, bootstrap не добавляется.

### Новый remote в старом локальном host

`appUrl` поддерживает старый dev-прокси: если страница открыта на `localhost`,
`127.0.0.1` или `[::1]`, содержит строковый `window.__MAIN_MFE_BASE_PATH` и не
содержит Chef deployment meta или bootstrap-маркер
`script[data-chef-main-mfe-base-path]`, API remote с другого origin направляется
на origin страницы. Путь состоит из legacy-префикса и собственного mount remote.
Например, `/demo-shell` и `https://apps.example.com/demo-layout/` дают
`http://localhost:3050/demo-shell/demo-layout/api/events` для `appUrl("/api/events")`.
Для WebSocket смените протокол результата на `ws:` или `wss:` как обычно.

Старый host должен уже проксировать этот mount на сервер remote с сохранением
Cookie. Браузер прикладывает cookies локального host; runtime не читает и не
копирует токены. Вложенный маршрут страницы не влияет на префикс прокси.

Явный `server.publicUrl` сохраняет приоритет. Уже локальные адреса, загрузка
ресурсов, новый Chef host и страницы на нелокальных доменах не переключаются.
Нестандартные локальные DNS-имена автоматически не распознаются. Префикс
проверяется как путь; URL, query, fragment и выход за mount отклоняются.
Для включения совместимости обновите Chef/runtime и пересоберите remote;
изменять вызовы `appUrl` и пересобирать старый host не требуется.

### Имена контейнеров Module Federation

Chef постоянно использует прежнюю схему имён Micro Arch, без флага:
`@demo/layout` → `demo_layout`, `@my-team/my-app` → `my_team_my_app`.
Удаляется начальный `@`, `/` и все дефисы заменяются на `_`. Если scope
начинается с цифры, добавляется начальный `_` для допустимого JS-идентификатора.
Публичные импорты `@scope/name/expose`, URL manifest и пути прокси не меняются.
Build, dev и `chef types` используют одну нормализацию.

Это важно при взаимных импортах старых и новых приложений: контейнер и его
потребители используют одинаковую идентичность в snapshot MF. При прежнем
hex-кодировании `chef_…` один remote мог получить полноценный snapshot под
новым именем и пустой snapshot под старым, вызывая `RUNTIME-011`.

После обновления пересоберите и разверните приложения, ранее собранные новым
Chef с именами `chef_…`. Старые host/remotes пересобирать не требуется.
Связанные Chef-приложения обновляйте согласованно; затем обновите страницу,
чтобы runtime не сохранял старое состояние. Не оставляйте в связанном графе
смесь hex-артефактов и артефактов с прежними именами.

`@demo/my-app` и `@demo/my_app` дают один контейнер `demo_my_app`.
Chef отклоняет такие конфликты между приложением и его объявленными remotes,
а также между самими remotes, до сборки или загрузки типов. Проверка не знает
полного удалённого графа: уникальность нормализованных имён на всём стенде
обеспечивает проект.

## Прокси remotes

В `chef dev` каждый объявленный remote автоматически получает proxy ресурсов
и сервера. Достаточно `remotes: ["@demo/layout"]` и `devOrigin`:

```text
POST http://localhost:3000/demo-layout/api/events
  → POST <devOrigin>/demo-layout/api/events
```

Передаются HTTP-методы, тело, query, Cookie и Authorization; поддерживается
WebSocket и ответный Set-Cookie. Для отдельного remote передачу credentials
можно отключить через `serverProxy: { credentials: false }`. Chef направляет
запрос опубликованному серверу remote, который обслуживает свои backends;
читать его конфигурацию или повторять backends локально не нужно.

Публичный маршрут — каталог manifest из entry. Если manifest в корне origin,
публичный маршрут берётся из имени `/<scope-name>` вместо перехвата `/`.
Явные Elysia handlers и backends имеют приоритет. Среди вложенных remote paths
выбирается наиболее длинный; совпадающие пути разных remotes и пересечение
с непустым basePath host отклоняются до запуска. Эти публичные маршруты
располагаются от корня локального origin независимо от basePath host.
В dev вложенные зависимости с root-relative entry обнаруживаются по мере
загрузки MF-манифестов: перед ответом регистрируются их публичные HTTP/WS
маршруты. Origin и политика credentials наследуются от родительского proxy.
Произвольные соседние приложения не обнаруживаются. Подробный
[контракт и ограничения](../website/src/content/docs/federation/proxy.md#вложенные-зависимости-в-dev).

`appUrl` в remote работает автоматически: resources идут через
`<B>/__chef/apps/<name>/assets/`, API — через `<B>/__chef/apps/<name>/server/`.
Readonly resource transport по-прежнему не передаёт credentials. Это разделение
не требует отдельного `serverProxy` в dev. Для прямого root-relative URL
в приложении префикс remote указывается явно, для `appUrl` он не нужен.

В `build --proxy-remotes` по умолчанию проксируются только ресурсы через
`<B>/__chef/remotes/<name>/` (GET/HEAD, без credentials). В preview также
работает [весь публичный путь remote](SERVER.md#прокси-ресурсов-микрофронтов-в-сборке)
по HTTP и WebSocket, например `/demo-layout/*`, даже без `serverProxy`.
Через ресурсный прокси приходит и JS со встроенным конфигом.
Вызов `appUrl` для произвольного API выдаёт ошибку.
Чтобы remote использовал `appUrl` для API через host, включите транспорт:

```ts
federation: {
  remotes: [{
    name: "@demo/layout",
    entry: "https://apps.example.com/demo-layout/mf-manifest.json",
    serverProxy: {},
  }],
},
```

Assets идут через `<B>/__chef/apps/<name>/assets/`, серверные запросы — через
`<B>/__chef/apps/<name>/server/`. `appUrl` выбирает серверный маршрут автоматически,
включая вложенные прокси. Поддерживаются HTTP-методы, тело, query и WebSocket.
Upstream ограничен каталогом manifest объявленного remote; произвольные адреса
и выход из этого пути не разрешаются. При CDN используйте `server.publicUrl`.

В preview, как и в dev, серверные маршруты по умолчанию передают Cookie,
Authorization и ответный Set-Cookie. Это относится и к абсолютным entry.
Для отключения у конкретного remote задайте `serverProxy: { credentials: false }`.
В standalone для передачи сессии требуется `serverProxy: { credentials: true }`.
Cookie Path/Domain и Location не переписываются.
Обычный build без `--proxy-remotes` использует прямой entry; `serverProxy`
не включает прокси в таком build. Сквозной HMR удалённого приложения не гарантируется.

## HTML, HMR и внешний роутер

В HTML D+A добавляются только к помеченным Chef скриптам и stylesheet/preload
ресурсам текущей компиляции при `auto`. Авторские root-relative ссылки,
внешние assets и CDN автоматически не меняются. Переписанный HTML выдаётся
с `Cache-Control: no-store`; файлы сборки на диске не изменяются.
Meta bootstrap не требует inline JavaScript или ослабления CSP.
При самостоятельной раздаче статики хостинг должен выполнить эти подстановки.

Внешний роутер направляет HTML, manifest, JS/CSS, public assets и WebSocket
upgrade нужному серверу, снимая D+A. Forwarding headers не служат источником
префиксов. Для dev за обратным прокси задайте публичные host/port HMR через
`rsbuild.configure` → `dev.client`; Chef согласует внешний и внутренний HMR-путь.

`backends.from` остаётся самостоятельным внутренним маршрутом и не дополняется B.
Например, для `appUrl("/api")` при B=`/shell` задайте `from: "/shell/api"`.
`backends.to` фиксируется при сборке; для переносимости подходят одинаковые
service DNS внутри namespace. Backend redirects, cookies и прикладные абсолютные
URL остаются ответственностью приложения.

## Миграция

- Уберите `PUBLIC_APP_PATH` и ручное склеивание адресов собственного API;
  используйте `appUrl("/…")`.
- Для strip ingress замените workaround с `output.assetPrefix` на
  `CHEF_APP_PREFIX` при запуске, верните `assetPrefix: "auto"` и пустой B.
- С непустым B пользовательские Elysia-маршруты теперь находятся под B.
  Уберите повторный B из `.get`/`.post`/`.ws`; обновите прежние root API-клиенты.
  Собственный `prefix` экземпляра Elysia остаётся вложенным в B.
- Служебные proxy remotes монтируются под B. В dev API включён автоматически;
  при `build --proxy-remotes` для него нужен `serverProxy`.
- Уберите `@micro-chef/runtime` из `shared`, включая нативные overrides MF.
- Для API при CDN задайте `server.publicUrl`. Для runtime-конфига CDN должен
  получать подготовленный JS от Chef и соблюдать его `no-store`.
