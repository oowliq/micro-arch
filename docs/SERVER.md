# Сервер Elysia

Micro Chef создаёт сервер автоматически. Адрес, порт и данные обработчиков задаются в `chef.config.ts`:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "admin", name: "host" },
  dev: { host: "127.0.0.1", port: 3000 },
  server: {
    host: "127.0.0.1",
    port: 3000,
    options: { serviceName: "host" },
  },
});
```

Дополнительные обработчики находятся в необязательном `chef.server.ts`:

```ts
import { defineServer } from "@micro-chef/cli/server";

export default defineServer({
  routes(app, context) {
    return app.get("/api/health", () => ({
      status: "ok",
      service: context.options.serviceName,
    }));
  },
});
```

Файл автоматически ищется в root проекта, в том числе при `--root` и `--config`
в другой директории. Без файла работают модули из `server.modules`, встроенные
proxy, static и dev/HMR.
Изменение серверного модуля требует перезапуска dev-команды.

## Серверные модули пресетов

Пресет или приложение может подключить несколько модулей через
`server.modules`. Каждый экспортирует такой же `defineServer({ setup?, routes?, excludeAssets? })`:

```ts
import { createDefaultPreset, definePreset } from "@micro-chef/cli";

export default definePreset({
  extends: createDefaultPreset(),
  server: {
    modules: [
      import.meta.resolve("./headers.js"),
      import.meta.resolve("./routes.js"),
    ],
    options: { serviceName: "shared" },
  },
});
```

Это пример entry point собранного пакета пресета: `.js` указывает на его готовые
серверные артефакты. Ссылки через `import.meta.resolve` привязаны к пакету
пресета, включая транзитивные зависимости под pnpm. Альтернативы — имя
экспортируемого модуля (`"@example/chef-preset/server"`), абсолютный путь или
относительный путь (`"./server/headers.ts"`). Имена пакетов и относительные
пути разрешаются от root приложения, даже при `--config` в другой директории.
Ссылка должна вести на локальный файл; сетевые URL не поддерживаются.

Внутри `headers.ts` пакета:

```ts
import { defineServer } from "@micro-chef/cli/server";
import { conditionalHeaders } from "./conditional-headers";

export default defineServer({
  setup(server) {
    return server.use(conditionalHeaders);
  },
});
```

Здесь `conditionalHeaders` — собственный Elysia-плагин пакета пресета,
не встроенная функция Micro Chef. Реализация middleware и её зависимости
попадают только в серверную сборку.

Списки добавляются в порядке родительский пресет → дочерний пресет → приложение.
Внутри каждого списка порядок сохраняется; `[]` не удаляет унаследованные
модули. Трансформер может заменить итоговый `server.modules`, в том числе
очистить его через `[]`. Локальный `chef.server.ts` добавляется последним,
независимо от списка. Повтор одного реального файла, включая symlink и явную
ссылку на локальный `chef.server.ts`, вызывает ошибку.

Сначала выполняются все `setup` на общем корневом сервере, затем `routes`
каждого модуля в отдельном приложении под `basePath`. Локальные route-hooks
из одного модуля не применяются к соседнему; явно scoped/global hooks
сохраняют правила Elysia. Все модули получают общий неизменяемый снимок
`context.options`. Возврат нового экземпляра из `setup` заменяет текущий
корень; для сохранения настроек предыдущих модулей изменяйте переданный сервер.
Если до замены уже выполнялись другие `setup`, Chef предупреждает о потере
их настроек. Номера модулей считаются с единицы по итоговому списку, включая
локальный модуль. Если прежний корень уже содержит зарегистрированный через
Chef прокси запросов или resolver адресов backend, замена завершится ошибкой.
Это защищает маршрутизацию feature-стенда. Для изолированных маршрутов
используйте `routes`.

Регистрируйте прокси и resolver только в `setup`. В изолированном `routes`
они недоступны корневому серверу, поэтому Chef отклоняет такую регистрацию.
В `installRequestProxy` и `installBackendTargetResolver` из
`@micro-chef/plugin-elysia/proxy` можно передать третьим аргументом
функцию освобождения ресурсов. Chef ожидает её выполнения при остановке
и при ошибке инициализации. До запуска сервера при ошибке очищаются только
зарегистрированные ресурсы, пользовательские `onStop` не вызываются.

В dev модули импортируются при запуске сервера. Build разрешает ссылки
и включает модули с зависимостями в артефакт, но не исполняет их. Preview
и standalone используют код из сборки; исходные серверные файлы и установленный
пакет пресета для исполнения этого кода не требуются. Обычная загрузка
конфигурации команды preview сохраняется. Формат default export проверяется
при запуске сервера. Help и сторонние команды серверные модули не импортируют.

Отдельный пакет `@micro-chef/server-feature-proxy` предоставляет готовый
модуль для feature → обычный стенд по 404 manifest и `/runtime` для направления
вложенных MFE через прокси точки входа без catch-all ingress.
При `target: kubernetes` этот же модуль выбирает feature Service для backend
по DNS перед отправкой запроса.
[Подключение через пресет](FEATURE-PROXY.md).

## Доступ к точке входа и типам

Добавьте `@micro-chef/server-entry-point` в зависимости приложения и подключите
в `chef.config.ts` перед сборкой.

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "widgets" },
  server: { modules: ["@micro-chef/server-entry-point"] },
});
```

В общем пресете используйте `import.meta.resolve("@micro-chef/server-entry-point")`
из пакета пресета. При запуске `bun dist/server/index.js` модуль проверяет
`CHEF_ENABLE_ENTRY_POINT`. Только `true` без учёта регистра или `1` открывают
корневые `index.html`, `@mf-types.d.ts` и `@mf-types.zip`. Для смены значения
достаточно перезапустить сервер.

Когда доступ закрыт, встроенная статика возвращает 404 и для запросов,
которые обычно получают корневой HTML через `basePath` или SPA fallback.
Вложенные файлы, `mf-manifest.json`, чанки, API, dev и preview работают
как раньше. Если потребители скачивают типы с этого сервера, укажите
доступный источник типов или откройте доступ.

Файлы остаются в сборке. При прямой раздаче через nginx или CDN ограничения
нужно настроить и там. Если [плагин Kubernetes](CONFIGURATION.md#точка-входа-для-kubernetes)
удалил страницу при сборке, флаг её не восстановит.

## Lifecycle серверного модуля

После `setup` и `routes` собранный сервер однократно вызывает синхронный
`excludeAssets(command)` у каждого модуля с этим методом. Аргумент равен
`"preview"` или `"start"`. Метод возвращает массив точных путей относительно
каталога сборки без начального слеша. Сервер объединяет исключения перед
подготовкой статики. В dev этот метод не вызывается.

`setup` и `routes` получают Elysia и контекст `{ command, target, mode, logger, options }`.
`target` приходит из build metadata в production и из команды в dev.
Допускается async-функция, возврат расширенного приложения либо изменение
переданного экземпляра без возврата. `listen`/`stop` выполняет Chef.

`setup` вызывается на корневом сервере до регистрации пользовательских маршрутов
и встроенных обработчиков. Здесь подключаются общие плагины, middleware и
параметры `serve`. Корень не заменяется при заданном `basePath`. Например,
заголовки только для шрифтов можно добавить штатным lifecycle Elysia:

```ts
export default defineServer({
  setup(server) {
    return server.onAfterHandle(({ request, set }) => {
      if (new URL(request.url).pathname.endsWith(".woff2")) {
        set.headers["Timing-Allow-Origin"] = "https://portal.example.com";
      }
    });
  },
  routes(app) {
    return app.get("/api/version", () => ({ version: "1" }));
  },
});
```

`routes` работает с отдельным приложением: его локальные `onBeforeHandle`,
`onAfterHandle` и другие route-hooks применяются к его маршрутам, одинаково
при пустом и непустом `basePath`. Сохраняются правила Elysia: `onRequest`
глобален даже внутри plugin, а явно scoped/global hooks могут выходить за
локальную область. Общие hooks размещайте в `setup`, авторизацию локального
API — в `onBeforeHandle` внутри `routes`. Root-маршруты из `setup` не получают
`basePath`; `prefix` корня запрещён, используйте `group`. Health-пробы работают
отдельно и обходят пользовательские middleware/авторизацию.

`onAfterHandle` выполняется на своём этапе lifecycle; ранний ответ из
`onRequest` не проходит все последующие hooks. Для заголовка на всех статусах,
включая ранние ответы и health, используйте декларативный `server.headers`.

Пользовательские маршруты монтируются под `basePath` вместе со статикой:
`.get("/api/health", ...)` при `basePath: "/app"` доступен как `/app/api/health`.
Это относится и к WebSocket. Собственный `prefix` возвращённого экземпляра
Elysia из `routes` становится вложенным в `basePath`; lifecycle hooks
сохраняются. Параметры сервера задавайте в `setup`. Runtime config встраивается
в JS при запуске, отдельного endpoint нет.
Фронт использует `appUrl("/api/health")` из `@micro-chef/runtime`.
При strip ingress оставьте `basePath` пустым и задайте `CHEF_APP_PREFIX` при
запуске. [Адресация, feature deploy и миграция](DEPLOYMENT.md).

`server.options` — JSON-объект, который пресеты/трансформеры могут заменить;
он глубоко заморожен в dev и production. Функции, undefined, BigInt, Date,
NaN/Infinity, -0, Symbol, ключи `__proto__` и циклы отклоняются, чтобы снимок не менял значения молча. Значения сохраняются в серверной сборке:
runtime-секреты читайте из process.env внутри серверного модуля.

Старый inline `server.configure` в chef.config.ts удалён. Перенесите его тело
в `routes` отдельного файла (общие middleware — в `setup`), а захваченные build-time значения — в
`server.options`. Для типизации используйте `@micro-chef/cli/server`;
основной `@micro-chef/cli` предназначен для build-конфигурации.
Файл `chef.server.config.ts` больше не поддерживается: переименуйте его в
`chef.server.ts`, helper — в `defineServer`, `configure` разделите на `setup`
и `routes`. Старое имя вызывает ошибку даже при наличии нового файла.

## Заголовки ответов

`server.headers` задаёт общие HTTP-заголовки. У каждого заголовка обязательны
`value` (строка или `null`) и `inherit` (наследуется ли ответами объявленных backend).
В `backends[].headers` можно переопределить наследуемые значения или добавить свои:

```ts
export default defineConfig({
  app: { scope: "admin", name: "host" },
  server: {
    headers: {
      "Timing-Allow-Origin": {
        value: "https://portal.example.com",
        inherit: true,
      },
      "X-Frontend": { value: "host", inherit: false },
    },
  },
  backends: [
    {
      from: "/api",
      to: "https://api.example.com",
      headers: {
        "Timing-Allow-Origin": "https://client.example.com",
        "X-Backend": "api",
      },
    },
  ],
});
```

Frontend и пользовательские маршруты получат оба общих заголовка. Ответы
`/api` получат своё значение `Timing-Allow-Origin` и `X-Backend`, без общего
`X-Frontend`. `inherit: false` не удаляет одноимённый заголовок, который уже
вернул upstream; backend также может явно задать его в собственном `headers`.
Имена сравниваются без учёта регистра. Порядок приоритета: готовый ответ →
выбранные общие заголовки → заголовки backend. Дубликаты имён внутри одного
словаря, неверные HTTP-имена и значения с переводами строк отклоняются.

Настройки действуют в dev, preview и standalone на всех HTTP-статусах,
включая 4xx/5xx и ошибки соединения 502/504. Это заголовки **ответа клиенту**;
заголовки запроса к upstream они не меняют. Пользовательский маршрут под
префиксом backend сохраняет общий набор, если прокси не выполнялся.
Health и автоматические прокси remotes получают общий набор; `inherit`
относится именно к элементам `backends`. Успешный WebSocket upgrade не меняется.
Cookies, статусы и потоковые тела сохраняются.

`null` — операция удаления: общий `{ value: null, inherit: true }` удаляет
заголовок и у backend, а backend может восстановить его строковым значением.
В `backends[].headers` удаление записывается как `"X-Upstream": null`.
Это работает и для встроенных defaults: `Cache-Control`, `ETag`,
`Last-Modified`, `X-Content-Type-Options`. Удалённые валидаторы не используются
для выбора условного ответа `304` ни в dev, ни в production.

Управляемый `security.csp` добавляется после этих заголовков и не отключается
backend-переопределением; конфликт его удаления с включённым `security.csp`
вызывает ошибку. Для отключения используйте `security.csp: false`.
Существующий `Cache-Control: no-store` не заменяется строковой настройкой,
включая health и подготовленные при запуске runtime JS/HTML. Общий Cache-Control
учитывается при выборе условного GET/HEAD-ответа frontend. Явный `null` удаляет
и `no-store`; такую настройку задавайте осознанно для runtime-зависимых ресурсов.
`X-Request-ID: null` скрывает ID из ответа, сохраняя внутренний ID access log
и запроса к upstream. Фиксированный строковый ID отклоняется.
`Vary` объединяется с полями готового ответа, включая `Accept-Encoding`;
wildcard `*` сохраняется, `Vary: null` отклоняется. Транспортные заголовки
(`Content-Type`, `Content-Length`, `Content-Encoding`, `Content-Range`,
`Accept-Ranges`, hop-by-hop поля) нельзя менять через эти словари: параметры
представления нужно менять вместе с самим ответом через `chef.server.ts`.
Строковая подмена общих `ETag`/`Last-Modified` тоже отклоняется, удаление
поддерживается. Неприменимые настройки вызывают ошибку, а не игнорируются.
Удаление валидатора из ответа backend не меняет обработку условий самим upstream.

Нативные заголовки из
`rsbuild.configure` сохраняют прежнюю область действия; новые настройки имеют
приоритет над ними. Для AOT и native Bun routes действуют те же ограничения
границы ответов, что для CSP ниже.

В пресетах `server.headers` заменяется целиком; `{}` очищает унаследованный
словарь. Это отдельно от `inherit`, управляющего ответами backend. Массив
`backends` также заменяется целиком. Production сохраняет оба набора в
сборочном снимке: после изменения нужно повторить `chef build`.

## Content Security Policy

`security.csp` в `chef.config.ts` задаёт общую политику для всех HTTP-ответов
Elysia в dev, preview и standalone: пользовательских маршрутов, frontend,
ошибок и backend-прокси. Существующие политики ответа сохраняются; общая
политика добавляется без дублирования. Статусы, cookies, заголовки и потоковые
тела сохраняются. Настройки и примеры — в
[CONFIGURATION.md](CONFIGURATION.md#content-security-policy).

Обработка готового Response общая для CSP и произвольных заголовков в
`src/response.ts` серверного плагина.
Она использует внутренний `Elysia.wrap` закреплённой версии 1.4.32:
поздние публичные hooks и defaults не охватывают все static/early/error
ответы. При обновлении Elysia обязательны проверки HTTP и WebSocket/HMR.
Успешные WebSocket upgrade проходят без изменения. При включённой политике
`aot: false` (включая `ELYSIA_AOT=false`), `serve.routes` и `serve.error`
отклоняются до запуска сервера; используйте маршруты Elysia и `onError`.
Ошибки самого Bun вне Elysia остаются за границей этого слоя.

`wrap` отключает нативную оптимизацию литеральных маршрутов Elysia:
Bun больше не вычисляет для них автоматический ETag. Для условного кеширования
такого маршрута задавайте ETag и обработку If-None-Match явно.
Явные ETag, ответы 304 и Content-Type сохраняются. Собственный обработчик
frontend-файлов Chef поддерживает собственные ETag/304 независимо от этой оптимизации.

## Production HTTP: кеши и сжатие

`chef preview` и standalone используют одинаковый обработчик ресурсов:

| Ресурс                                                                  | Cache-Control по умолчанию            |
| ----------------------------------------------------------------------- | ------------------------------------- |
| JS/CSS, изображения, шрифты с content hash, подтверждённым компилятором | `public, max-age=31536000, immutable` |
| HTML и JSON, включая MF manifest                                        | `no-cache`                            |
| Файлы без content hash, в том числе из public                           | `public, max-age=0, must-revalidate`  |
| JS с runtimeConfig и HTML с runtime-префиксом                           | `no-store`                            |
| Ошибки раздачи файлов                                                   | `no-store`                            |

`no-cache` разрешает хранить ответ, но требует перепроверки перед использованием.
Годовой кеш определяется метаданными сборщика, а не регулярным выражением имени:
`public/logo.deadbeef.png` автоматически не становится immutable. Явный
`Cache-Control` из `rsbuild.configure` → `server.headers` сохраняется, кроме
подготовленных при запуске runtime JS/HTML: они всегда no-store.

Сильный ETag вычисляется по SHA-256 байтов каждого представления. GET/HEAD
поддерживают If-None-Match (включая списки и weak tags), Last-Modified и
If-Modified-Since; If-None-Match имеет приоритет. Ответ 304 не содержит тела,
сохраняет кеш-заголовки, CORS/Vary и CSP. У no-store runtime JS/HTML нет валидаторов.
HEAD возвращает размер и заголовки соответствующего GET без тела.

Brotli и gzip готовятся при build для HTML, JS, CSS, JSON, SVG, текста и WASM
от 1 КиБ до 16 МиБ, только если результат меньше исходника. Верхняя граница
ограничивает временную память компрессора; более крупные файлы раздаются с диска
без сжатия. PNG/JPEG/WebP/AVIF, WOFF/WOFF2, архивы и медиа повторно не сжимаются.
Выбор учитывает Accept-Encoding, веса q и явный запрет кодирования; добавляется
Vary: Accept-Encoding, недопустимые представления дают 406. Сжатые копии лежат
в закрытом `server/assets-*`, их URL не публикуются.

Runtime JS и HTML с префиксом сжимаются после подстановок при запуске и хранятся
в памяти. Сжатые build-time файлы для этих ответов не используются. Обычная
статика читается с диска, большие файлы не загружаются целиком на HTTP-запросе.
Сборка — неизменяемый снимок: изменение dist требует новой сборки и перезапуска.

Поддерживаются одиночные byte ranges, включая суффикс и открытый конец:
206/Content-Range, 416 для недостижимого диапазона, If-Range. Несколько диапазонов
игнорируются с полным ответом. При Range предпочтительно несжатое представление,
если клиент его разрешает. Для всех файлов выставляется nosniff; MIME шрифтов,
изображений и других форматов определяется по исходному файлу. Отсутствующий
asset с расширением получает 404, а не index.html.

## Статические файлы public

Положите статические файлы в `public/` в root проекта. Дополнительная
конфигурация не требуется: стандартный backend использует `server.publicDir`
Rsbuild. Имена и содержимое файлов сохраняются, вложенные каталоги тоже.

Для `public/images/logo.svg`:

| basePath        | URL в dev, preview и production | Файл после build       |
| --------------- | ------------------------------- | ---------------------- |
| `""`            | `/images/logo.svg`              | `dist/images/logo.svg` |
| `"/demo/shell"` | `/demo/shell/images/logo.svg`   | `dist/images/logo.svg` |

`chef dev` читает файлы из `public/`; изменения доступны при следующем запросе.
`chef build` копирует содержимое в `output.dir` (по умолчанию `dist`), без
промежуточного каталога `public`. `chef preview` и standalone-сервер используют
эту копию: исходная папка `public/` при запуске готовой сборки не нужна.
Для обновления файлов production нужна повторная сборка.

При поиске локального файла повторные слеши внутри пути считаются одним.
Например, `/locales//ru/messages.json` и `/locales/ru/messages.json`
обращаются к одному файлу. URL запросов к бэкендам и remotes не меняются.

Сервер получает список публичных файлов текущей сборки. Если отключить
очистку через `output.cleanDistPath: false` в Rsbuild, на диске могут остаться
старые файлы. Preview и standalone их не публикуют. Помещайте дополнительные
ресурсы в `public/` или добавляйте их в assets компиляции.

Каталог `server/` в сборке зарезервирован для серверного кода; production
не раздаёт его и файлы с сегментами пути, начинающимися с точки.
В `public/` размещайте только файлы, предназначенные для публикации.

## Серверный Chef-плагин

По умолчанию CLI регистрирует `createElysiaPlugin()` (`id: "chef:elysia"`, `apiVersion: 1`). Плагин синхронно добавляет провайдер в `serverProviderPoint` из `@micro-chef/server`. Elysia и серверные handlers импортируются лениво. Help/version и сторонние команды не загружают серверный модуль.

Сервер определяется составом Chef-плагинов. `preset` — один объект настроек и `plugins` с необязательным родителем `extends`. Плагины цепочки и проекта объединяются; явный пресет заменяет неявный стандартный. Чтобы заменить Elysia, соберите свой набор без неё и зарегистрируйте выбранный `ServerProvider`. Например, локальный модуль `server-provider` экспортирует реализацию контракта:

```ts
import { defineConfig, definePlugin } from "@micro-chef/cli";
import { createRsbuildPlugin } from "@micro-chef/plugin-rsbuild";
import { serverProviderPoint } from "@micro-chef/server";
import { provider } from "./server-provider";

const companyServer = definePlugin({
  id: provider.id,
  apiVersion: 1,
  setup(api) {
    api.extensions.contribute(serverProviderPoint, (providers) => [
      ...providers,
      provider,
    ]);
  },
});

export default defineConfig({
  app: { scope: "admin", name: "host" },
  preset: { plugins: [createRsbuildPlugin(), companyServer] },
  server: { host: "127.0.0.1", port: 3000 },
  dev: { host: "127.0.0.1", port: 3000 },
});
```

Для общего корпоративного набора используйте `definePreset({ plugins, server, configTransformers })` и `preset: companyPreset`. Дополнительные плагины указываются через `plugins`. Все они участвуют в едином графе id/apiVersion/requires/before/after и проверках конфликтов команд. `preset: {}` — пустой набор; отсутствие `preset` включает стандартный. Для дополнения родительского набора используйте `extends`; замены плагинов по id нет. В собственный набор MF нужно включать явно, если он необходим.

Добавление второго серверного провайдера вызывает ошибку при build/dev/preview. Отсутствие провайдера тоже вызывает ошибку до создания сборщика. Проектный help выполняет трансформеры и setup, без выбора и запуска провайдера. Поле `serverPlugin` удалено и отклоняется схемой.

`@micro-chef/server` использует Core, Zod и стандартные типы Node HTTP. Общая `backendsSchema` принадлежит серверному пакету: CLI включает её в полную схему `ChefConfig`, а standalone проверяет runtime-конфигурацию через `normalizeBackends`. Core по-прежнему не знает про серверы. Контракт:

| Метод провайдера  | Вход и ответственность                                                                                                                                                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build(input)`    | После frontend-сборки получает `root`, `configFile`, фактический `outputDirectory` и `settings`: base, host/port, mode, CORS origins, headers, silent, готовые backends, resourceProxies и options. Создаёт собственный production-артефакт. |
| `startDev(input)` | Получает `root`, resolved `server`, контекст command/mode/logger, `backends`, `websocketPath` и `bridge` (middleware, подключение WebSocket, afterListen). Возвращает `ServerHandle`.                                                        |
| `preview(input)`  | Получает `outputDirectory`, `signal` и явные host/port overrides с logger/command. Запускает свой готовый артефакт без компилятора; перед запуском проверяет отмену после асинхронных загрузок.                                              |

`ServerHandle.close()` освобождает серверные ресурсы; необязательный `onError(listener)` возвращает функцию отписки для ошибок после запуска. При неуспешном startup провайдер сам освобождает частично созданные ресурсы. При успешном startup командный lifecycle закрывает провайдер перед компилятором и снимает подписки. Провайдер не владеет сигналами процесса и не вызывает `process.exit` в dev/preview. Тяжёлые импорты располагаются внутри методов, а не в setup или верхнем уровне локального модуля.

Необязательный метод `resolveBuildInputs(root, server)` возвращает до очистки
каталога сборки список путей к серверным исходникам. Сборщик проверяет,
что файлы находятся вне output, и передаёт их провайдеру в `input.inputFiles`.
В `input.publicAssets` провайдер получает относительные пути публичных
файлов текущей сборки, включая скопированные ресурсы из `public/`.
При прямом вызове низкоуровневого `buildProduction` без списка файлов
вызывающий код отвечает за чистоту подготовленного каталога.

Провайдер может объявить `reservedOutputPaths: readonly string[]` — пути
файлов или каталогов внутри `outputDirectory`, принадлежащие серверному
артефакту. Пути относительные, с `/`, без завершающего слеша и сегментов
`.`/`..`; сегменты не заканчиваются точкой или пробелом для переносимости
на Windows. Elysia резервирует `server`; сторонний provider объявляет свои
пути, отсутствие поля означает отсутствие резервов. Rsbuild перед записью
проверяет все assets компиляции, включая добавленные нативными плагинами:
файлы не должны выходить из output или пересекаться с резервами. Учитываются
символьные ссылки и различия регистра для переносимости между ОС.
Например, `output.distPath.js = "server"` с Elysia вызывает ошибку build,
а не создаёт приложение с недоступными JS в preview.

`chef.server.ts` — источник пользовательских Elysia-обработчиков в dev и production. `createElysiaPlugin()` не принимает callback отдельным аргументом. Общий ServerProvider получает root и данные options, а загрузкой runtime-модуля владеет серверный backend. Core и Rsbuild не импортируют Elysia-типы.

`preset`, `extends`, `configTransformers` и `plugins` исключаются из resolved config команд; экземпляры плагинов не замораживаются. Standalone получает снимок серверных данных и отдельный серверный модуль; исходные пресеты не импортируются. Формат `dist/server/index.js`, описанный далее, принадлежит Elysia; сторонний провайдер отвечает за свой формат поставки.

`createRsbuildPlugin()` не требует Registry или CLI overrides. Он сохраняет `api.extensions.apply` для выполнения contributors в handlers; вызов до завершения setup всех плагинов запрещён. Command options передаются при выполнении команды. Внутренний executor не раскрывается в пользовательских Rsbuild configure/contributor contexts.

## Команды

- `chef dev` — публичный HTTP/WebSocket сервер Elysia под Bun. Внутренний loopback-сервер соединяет Node middleware Rsbuild с Elysia; браузер использует только публичный порт. Rsbuild отвечает за watch и HMR. Публичный порт фиксирован.
- `chef build` — frontend assets и MF manifest остаются в `dist`; дополнительно создаётся `dist/server/index.js`.
- `chef preview` — импортирует готовый серверный результат; не собирает приложение и не создаёт Rsbuild. Адрес берётся из `server.host/port`, сохранённых при build. Явные `--host`/`--port` имеют приоритет.

`chef dev` использует отдельные `dev.host/port`, независимо от `mode`.
Defaults обеих секций — `localhost:3000`, без наследования между ними;
общие серверные options, headers и modules действуют в обоих окружениях.
[Конфигурация и миграция](CONFIGURATION.md#адреса-dev-и-production).

Самостоятельный production-запуск:

```sh
bun --no-env-file dist/server/index.js
```

Переносится весь `dist`, включая frontend и `server`. Для проверенных JS-зависимостей исходники и node_modules не нужны. Нативные addons, динамические вычисляемые импорты и дополнительные файлы пользовательских плагинов не становятся автоматически переносимыми — их поставку нужно проверять отдельно. Поддерживаемый runtime — Bun, не Node.js. HTTPS можно завершать внешним reverse proxy; нативная настройка HTTPS Rsbuild не переносится на Elysia.

## Конфигурация при сборке и запуске

Серверная сборка включает `chef.server.ts` и его зависимости обычным
Bun.build. Ни top-level код этого модуля, ни configure во время build не
исполняются. AST-проекции, Function.toString и повторного импорта исходного
chef.config.ts в production нет. Серверный модуль не должен импортировать
сборочную конфигурацию или компилятор; зависимости от Rsbuild/Rspack отклоняются.

При dev модуль загружается из проекта; preview и standalone используют
собранный модуль и снимок настроек. Контекст: command=dev/preview/start,
mode выбранного dev-запуска либо mode сборки для production. Backend URL,
host/port и options фиксируются после трансформаций при build. Явные host/port
overrides имеют последний приоритет. Build-time данные не нужно заново получать
из внешнего источника при standalone-запуске.

CLI preview готовит текущий chef.config.ts для запуска команды, но не загружает
текущий chef.server.ts. Проектная справка выполняет трансформеры основного
конфига, но серверный модуль не импортирует. Глобальные help/version не загружают
ни один проектный конфиг.

CLI загружает `.env`, `.env.local`, `.env.<mode>` и `.env.<mode>.local` из root
до импорта конфига; process env имеет высший приоритет, затем последние файлы
списка. Runtime env остаётся доступным серверному модулю в dev/preview/standalone
и не заменяет снимок URL/host/port/options. `--mode` preview выбирает env-файлы,
но mode в контексте готового сервера остаётся mode сборки. Самостоятельный
`bun --no-env-file dist/server/index.js` загрузчик CLI не вызывает: передавайте
окружение процессу при запуске. `.env` не копируются в dist, весь env не
встраивается в bundle. Не сохраняйте runtime-секреты в server.options.

При запуске через Turbo дополнительные server env из окружения процесса нужно явно разрешить в `turbo.json`; общий passthrough по-прежнему ограничен `PUBLIC_*`.

## Удалённые env

`chef.env.ts` — необязательный ранний загрузчик CLI, отдельный от ChefPlugin/setup. Default export имеет тип `EnvLoader`: `({ mode, command, target, root, signal }) => Promise<Record<string, string>>`. Типы `EnvLoader` и `EnvLoaderContext` экспортируются из `@micro-chef/cli`. Локальные env доступны уже при импорте загрузчика, поэтому URL и токен сервиса можно брать из `process.env`.

CLI вызывает загрузчик один раз на проектную команду до импорта `chef.config.ts`. Поиск всегда в root, независимо от `--config`. Возвращённые значения имеют приоритет выше окружения процесса и всех env-файлов. Они не проходят повторный dotenv-expand: доллар и пустые строки сохраняются буквально. Неверный результат отклоняется целиком; имена должны быть непустыми, без `=` и NUL, значения — строками без NUL. Значения и исходные ошибки загрузчика не выводятся даже с `--debug`, поскольку ответ сервиса или исключение могут содержать секреты. Сам пользовательский код отвечает за свои логи.

Передавайте `signal` в сетевой запрос для штатной отмены. Если загрузка завершилась после отмены, результат не применяется. Ошибка импорта, выполнения или валидации останавливает команду до конфига. После команды и cleanup CLI восстанавливает перекрытые значения; изменения, сделанные самой командой, сохраняются. Нет автоматического polling, кеша или retry.

Это действует для dev/build/preview, сторонних команд и проектной справки. Глобальные help/version не исполняют загрузчик. Preview заново получает env для своего mode; клиентские PUBLIC_* уже зафиксированы предшествующей сборкой. `chef.env.ts`, его код и ответ не встраиваются в production bundle; standalone-сервер по-прежнему получает окружение процесса при запуске.

## HTTP и ресурсы

Пользовательские маршруты имеют приоритет. Frontend по умолчанию обслуживается из корня. Верхнеуровневый `basePath`, например `"/demo/shell"`, задаёт префикс без обязательного завершающего слеша; он сохраняется в production metadata. Нативный override `rsbuild.configure` → `server.base` также учитывается. Статика ограничена списком публичных файлов сборки: `server/`, скрытые и добавленные после сборки файлы не публикуются. Отсутствующий JS/JSON возвращает 404; SPA fallback работает для HTML-навигации без расширения. Существующий пользовательский API 404 не подменяется HTML.

В production сохраняются статические headers и строковый CORS allowlist Rsbuild. Правила кеширования, приоритет явного Cache-Control и исключения для runtime JS/HTML описаны выше в разделе «Production HTTP: кеши и сжатие». Для расширенных политик CORS и нестандартной обработки запросов используйте Elysia-плагины через `setup` в chef.server.ts. Сквозной remote HMR и несколько сборщиков на одном публичном порту пока не заявляются.

HTTP-мост dev передаёт исходные байты ответа компилятора без распаковки, сохраняя Content-Encoding, Content-Length, cookies и статусы. Для него и backend-прокси используется одинаковая фильтрация hop-by-hop заголовков. WebSocket-мост остаётся отдельным адаптером для локального HMR.

Ошибки серверной сборки выводят нативную диагностику Bun с местом ошибки и фрагментом исходника уже без --debug. Снимок конфигурации и значения env в диагностику не добавляются.

## Проверки состояния сервера

Стандартный Elysia-провайдер автоматически обслуживает проверки в dev, preview
и standalone, независимо от `--target`:

| Путь                | Значение                                |
| ------------------- | --------------------------------------- |
| `/health/liveness`  | HTTP-сервер способен обработать запрос  |
| `/health/startup`   | Первичная подготовка сервера завершена  |
| `/health/readiness` | Сервер запущен и ещё не начал остановку |
| `/health`           | Алиас readiness                         |

GET возвращает `200 {"status":"ok"}` или `503 {"status":"unavailable"}`.
HEAD возвращает тот же статус без тела. Другие поддерживаемые Bun методы
возвращают 405 с `Allow: GET, HEAD`. Все ответы имеют `Cache-Control: no-store`.
Включённая CSP сохраняется; env, адреса зависимостей и диагностика не публикуются.

Четыре пути зарезервированы за Chef, доступны без пользовательской авторизации
и обрабатываются до пользовательских handlers, proxy и SPA fallback. Они всегда
расположены в корне HTTP-сервера: `basePath`, `CHEF_APP_PREFIX` и
`CHEF_DEPLOYMENT_PREFIX` их не переносят. Пользовательский `/api/health` остаётся
обычным маршрутом приложения. Внешнюю доступность проверок настраивает ingress.

Production готовит приложение, runtime-конфиг и assets до открытия порта.
Dev отмечает готовность после `afterListen` моста Rsbuild. До открытия порта
probe получает ошибку соединения, пока dev завершает запуск — startup/readiness
возвращают 503. Проверки не опрашивают backend или remotes, не оценивают
корректность фронтенда и не сбрасываются при очередной dev-пересборке.

Пример контейнерных probes, обращающихся непосредственно к порту Pod:

```yaml
ports:
  - name: http
    containerPort: 3000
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

Сервер в контейнере должен слушать доступный интерфейс, например
`server.host: "0.0.0.0"`, с соответствующим `server.port`. Параметры probes
нужно согласовать с временем запуска приложения. Семантика probes описана
в [документации Kubernetes](https://kubernetes.io/docs/concepts/workloads/pods/probes/).

При начале остановки readiness становится неготовой, startup остаётся успешной.
Пока listener доступен, readiness отвечает 503; после его закрытия соединение
не устанавливается. Начатым HTTP-запросам даётся до 5 секунд на завершение,
затем оставшиеся соединения, включая SSE, закрываются принудительно.
WebSocket начинают закрываться сразу. Повторный close ожидает то же завершение.
Внешний аварийный таймаут CLI и standalone — 7 секунд, оставляя время остальным
ресурсам. У Pod `terminationGracePeriodSeconds` должен покрывать этот бюджет
и время пользовательского preStop, если он задан. Фиксированной паузы ожидания
распространения readiness нет; согласование вывода Pod из ingress принадлежит
развёртыванию.

CLI управляет сигналами dev/preview; самостоятельный server entrypoint обрабатывает SIGINT/SIGTERM. Cleanup закрывает Elysia, HMR-соединения, внутренний HTTP и компилятор. Windows x64 остаётся обязательной платформой, но фактическое подтверждение требует Windows CI.

## Backend-прокси

```ts
export default defineConfig({
  app: { scope: "admin", name: "host" },
  backends: [
    { from: "/api", to: process.env.BACKEND_URL ?? "http://localhost:8080" },
    { from: "/reports", to: "https://reports.example.com/v1" },
  ],
});
```

Прокси автоматически подключаются в dev, preview и standalone production. `/api/users?id=1` отправляется на `http://localhost:8080/users?id=1`, `/reports/export` — на `https://reports.example.com/v1/export`. Пустой массив по умолчанию ничего не проксирует.

`from` — абсолютный путь от корня origin, независимо от `basePath`, без query, fragment и шаблонов. Завершающий слеш нормализуется; одинаковые префиксы запрещены. `/api` совпадает с `/api` и `/api/users`, но не `/apiary`. При пересечении выбирается самый длинный префикс. При `to: "https://backend/v1"` запросы `/api` и `/api/` остаются различными: `/v1` и `/v1/`. `from: "/"` перехватывает все запросы, не обработанные пользовательскими маршрутами, включая frontend assets. `to` проверяется только на тип string и сохраняется без разбора URL и нормализации. Для HTTP-прокси задайте адрес backend с нужным путём; к нему напрямую добавляются суффикс пути запроса и query. Завершающий `/` в `to` сохраняется и может дать двойной слеш при добавлении суффикса.

Пользовательские маршруты из `chef.server.ts` имеют приоритет; прокси выполняются перед frontend fallback. Передаются метод, query, сырое тело, Authorization/Cookie, статус и потоковый ответ backend, включая исходные сжатые байты и Content-Encoding. Hop-by-hop заголовки удаляются, Host соответствует backend. Редиректы не выполняются сервером; Location, Set-Cookie Path/Domain и содержимое ответа не переписываются. Backend должен выдавать их с учётом публичного адреса приложения. Backend-404 не подменяется SPA HTML.

При недоступности backend возвращается 502, при превышении таймаута 30 секунд
до получения заголовков — 504. После получения заголовков этот таймаут снимается:
он не ограничивает время жизни ответа/SSE. Idle timeout Bun отключается только
для HTTP-запросов, обслуживаемых API-прокси; отключение клиента отменяет upstream.
Адрес backend и содержимое запросов не выводятся в сообщениях ошибок.

Тела запросов и ответов передаются потоком, без накопления полного тела.
API-прокси (включая server proxy remotes) принудительно выставляет
`X-Accel-Buffering: no`, даже если backend прислал `yes`. Это действует в dev,
preview и standalone. Политика Cache-Control backend остаётся его собственной;
Chef не включает серверный кеш API и не сжимает/распаковывает его ответы.

Если перед Chef стоит nginx, для API location также задайте:

```nginx
proxy_http_version 1.1;
proxy_buffering off;
proxy_request_buffering off;
```

Chef не управляет внешним ingress. `X-Accel-Buffering` управляет буферизацией
ответа, но nginx может игнорировать его через `proxy_ignore_headers`;
буферизация upload требует отдельного `proxy_request_buffering off`.
См. [документацию nginx](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_buffering).

WebSocket поддерживается автоматически для тех же `{ from, to }` в dev, preview
и standalone. При upgrade схема `http:` меняется на `ws:`, `https:` — на `wss:`;
для отдельного WebSocket backend можно сразу указать `ws://` или `wss://`.
Замена префикса, query и приоритет самого длинного совпадения те же, что у HTTP.
Например, при `{ from: "/api", to: "http://localhost:8080/v1" }` клиент
`new WebSocket("ws://localhost:3000/api/events")` подключается к
`ws://localhost:8080/v1/events`. Пользовательские маршруты Elysia и локальный HMR
сохраняют приоритет.

Прокси передаёт Authorization, Cookie, Origin и пользовательские заголовки;
Host и служебные заголовки handshake создаются для нового соединения.
Subprotocol выбирает backend, выбранное значение возвращается клиенту.
Текстовые сообщения (включая JSON, числовые и пустые строки) и бинарные данные
передаются без преобразования; код и причина штатного закрытия сохраняются.
Служебные коды 1005/1006/1015 не отправляются как close frames.

Клиентский upgrade завершается после подключения upstream. Отказ handshake
или недоступность backend дают 502, ожидание дольше 30 секунд — 504.
Этот таймаут ограничивает только handshake, а не время жизни WebSocket.
Остановка Chef закрывает открытые и ожидающие подключения. Очереди relay
ограничены 1 MiB на направление: при переполнении соединение прерывается.
Это relay сообщений: ping/pong и compression обслуживаются отдельно на каждой
стороне; дополнительные заголовки ответа upstream handshake, включая Set-Cookie,
не копируются клиенту.

Production использует `backends`, зафиксированные при сборке после трансформаций конфигурации. Трансформер может выбирать адреса по `context.target`: `standalone` (по умолчанию) или `kubernetes`, заданному через `--target`. Например, `BACKEND_URL` нужно передать при `chef build`; изменение env при развёртывании не заменяет сохранённые URL. В `chef preview` исходный конфиг также проходит трансформации и CLI-валидацию, но URL прокси берутся из артефакта. Для запуска через Turbo разрешите нужные переменные отдельно в `turbo.json`; общий passthrough остаётся ограничен `PUBLIC_*`. [Трансформация конфигурации](CONFIGURATION.md).

## API серверного backend

Общие ServerBuildInput и ServerDevelopmentInput содержат root проекта.
Elysia buildProduction(root, outputDirectory, settings, projectConfigFile?)
получает готовые данные; projectConfigFile по умолчанию — chef.config.ts в root.
Путь используется для запрета прямого или косвенного импорта основного конфига
в серверный bundle, включая symlink и альтернативный --config.
Backend URL берутся только из settings.backends, данные — из settings.options;
старого fallback к исходному конфигу нет. startProduction принимает объект
ServerModule и metadata, а не export/factory основного конфига.

Rsbuild передаёт вычисленный `csp?: CspHeader` в `ServerDevelopmentInput`
и `ServerBuildSettings`; production сохраняет его в metadata. Elysia применяет
эту политику после пользовательского configure и загрузки его плагинов.
Обычные `headers` по-прежнему доступны альтернативным серверным провайдерам;
для покрытия собственных маршрутов им нужно обработать поле `csp`.

Общие заголовки с флагами наследования приходят провайдеру в
`ServerDevelopmentInput.server.headers` и `ServerBuildSettings.responseHeaders`.
`backends[].headers` сохраняет строковые backend-переопределения. Поле
`ServerBuildSettings.headers` по-прежнему содержит нативные заголовки Rsbuild
для frontend и не заменяет новый контракт общих ответов.

## Прокси ресурсов микрофронтов в сборке

`chef build --proxy-remotes` сохраняет в серверном артефакте маршруты
`/__chef/remotes/scope-name/`. Для каждого remote источник определяется как
в dev: абсолютный entry или относительный entry на `federation.devOrigin`.
Preview и standalone используют снимок build; изменение конфигурации или env
при запуске не заменяет upstream. Без флага маршруты не добавляются.

Прокси обрабатывает GET/HEAD перед backends и static/SPA fallback;
явные маршруты из chef.server.ts сохраняют приоритет. Cookies и
Authorization приложения не отправляются upstream, Set-Cookie не возвращается
браузеру. Query, статусы и исходное кодирование ресурсов сохраняются.
Redirect даёт 502, недоступный upstream — 502, таймаут до ответа — 504.
Manifest не переписывается: явные publicPath/getPublicPath могут вести на CDN.

После `build --proxy-remotes` команда `chef preview` проксирует весь публичный
путь каждого объявленного remote по HTTP и WebSocket. Каталог manifest
задаёт префикс независимо от того, указан относительный или абсолютный entry.
Например, для `/demo-layout/mf-manifest.json` запросы к `/demo-layout`,
`/demo-layout/settings`, `/demo-layout/events.json` и `/demo-layout/live`
попадают на сервер remote. Метод, расширение и имя вложенного пути не участвуют
в выборе remote. Если manifest лежит в корне, Chef использует `/<scope-name>`
и снимает этот префикс при пересылке. Корень host остаётся локальным.

Побеждает самый длинный совпавший префикс по границе сегмента. Разные адреса
или правила передачи credentials для одного публичного пути вызывают ошибку
при запуске preview. Ответы обработчиков и `backends`, включая 404, сохраняются.
Для GET/HEAD локальные файлы имеют приоритет. SPA fallback host не подменяет
ответ remote. Публичный путь и служебный серверный маршрут в preview,
как и в dev, передают Cookie, Authorization и ответный Set-Cookie по умолчанию.
Для отключения у конкретного remote задайте `serverProxy: { credentials: false }`.
Служебный ресурсный прокси всегда работает без credentials. В standalone
публичный путь не добавляется, серверный маршрут передаёт credentials
только при `serverProxy: { credentials: true }`. [Подробнее о serverProxy и appUrl](DEPLOYMENT.md#прокси-remotes).

Rsbuild contributor получает `proxyRemotes` и `addResourceProxy(mapping)`.
MF регистрирует сериализуемые `{ name, prefix, upstream }`, где upstream — полный
URL manifest. Сторонний ServerProvider получает `settings.resourceProxies`
и должен обслуживать их в своём артефакте. Можно использовать
`createResourceProxyHandler` из @micro-chef/server; Elysia подключает его
автоматически. Core не зависит от этих типов. Один статический хостинг
не исполняет серверный артефакт и сам прокси не создаёт.
