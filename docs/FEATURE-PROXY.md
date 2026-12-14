# Feature-прокси микрофронтов

`@micro-chef/server-feature-proxy` содержит серверный модуль и Federation
runtime-плагин. Подключите обе части в общем пресете **точки входа**:

```ts
import { createDefaultPreset, definePreset } from "@micro-chef/cli";

export default definePreset({
  extends: createDefaultPreset(),
  server: {
    modules: [import.meta.resolve("@micro-chef/server-feature-proxy")],
  },
  federation: {
    runtimePlugins: [
      import.meta.resolve("@micro-chef/server-feature-proxy/runtime"),
    ],
  },
});
```

Добавьте пакет в `dependencies` пресета, чтобы потребители устанавливали только
пресет. `import.meta.resolve` привязывает обе ссылки к пакету пресета и работает
с транзитивными зависимостями pnpm. Если пресет уже содержит runtimePlugins,
добавьте новый элемент в существующий список: при наследовании этот список
заменяется целиком.

Обе части включаются, только если `CHEF_DEPLOYMENT_PREFIX` непустой и не `/`.
Например `CHEF_DEPLOYMENT_PREFIX=/feature-42`. Префикс читается при запуске,
не встраивается при build; браузер использует deployment-контекст страницы.
Дополнительных options, origin-переменных, списков feature-приложений или
исключений нет. Корень пакета экспортирует ServerModule, `/runtime` — фабрику
MF-плагина. Это разные контракты, оба подключаются явно.

В следующих модулях и в `chef.server.ts` расширяйте переданный в `setup`
экземпляр Elysia. После установки feature-прокси замена корня прерывает
запуск, поскольку вместе с корнем теряется маршрутизация запросов.
Для отдельного приложения под `basePath` используйте `routes`.

## Backend Service в Kubernetes

Тот же серверный модуль автоматически выбирает feature backend для
`backends[]`, когда приложение собрано с `--target kubernetes` и при запуске
задан непустой `CHEF_DEPLOYMENT_PREFIX`, отличный от `/`. В dev используется
его `--target`. Новые options, runtime-плагин для API и изменения трансформера
не нужны: `backends[].to` сохраняет обычный адрес сервиса.

При `CHEF_DEPLOYMENT_PREFIX=/feature-42` адрес
`http://demo-api.products:8080/v1` проверяется как
`demo-api-feature-42.products.svc.cluster.local`. Есть DNS A или AAAA — запрос
отправляется на `http://demo-api-feature-42.products:8080/v1`; если обе записи
отсутствуют — на исходный адрес. Суффикс добавляется только к имени Service;
namespace, порт, путь и query сохраняются. Явно заданный адрес с этим суффиксом
используется без повторного добавления или fallback.

Namespace и cluster domain определяются из DNS search Pod (`/etc/resolv.conf`).
Поддерживаются `service`, `service.<текущий namespace>`, `service.namespace.svc`
и полный `service.namespace.svc.<cluster domain>`. Для другого namespace
используйте форму `.svc`. Внешние FQDN, IP и localhost не изменяются.
Без DNS-контекста Pod короткие имена не переназначаются; полные `.svc` имена
распознаются. Deployment должен быть одним допустимым DNS label. Если итоговое
имя Service превышает 63 символа, используется обычный backend.

Проверка происходит до отправки тела HTTP или WebSocket handshake. Статусы
API 404/5xx и ошибки соединения **не вызывают повтор запроса** на обычный backend.
DNS timeout/SERVFAIL также не означают отсутствие Service и возвращают ошибку
прокси. DNS подтверждает существование Service, но не readiness его endpoints.
Запрос, Cookie/Authorization и HTTP Set-Cookie проходят штатным backend
транспортом; дополнительного переписывания cookie Path или Location нет.

Chef объединяет только одновременные DNS-проверки одного имени и не сохраняет
завершённый выбор. Новый Service подхватывается последующими запросами без
перезапуска, с учётом кеширования DNS инфраструктурой/runtime. Проверка DNS
ограничена timeout 2 секунды, при остановке сервера запросы DNS отменяются.
Локальные server routes имеют приоритет. Механизм действует на `backends[]`
того Chef-сервера, где подключён модуль; gateway к дочернему MFE сам по себе
не изменяет backend-конфигурацию дочернего сервера.

## Вложенные МФЕ без изменения ingress

Runtime-плагин направляет same-origin `mf-manifest.json` на служебный путь
внутри mount точки входа. Пример для точки входа `demo-shell` и дочки `demo-a`:

```text
Браузер → /feature-42/demo-shell/__chef/feature-proxy/L2RlbW8tYQ/mf-manifest.json
Сервер  → /feature-42/demo-a/mf-manifest.json
При 404 → /demo-a/mf-manifest.json
```

`L2RlbW8tYQ` — base64url пути `/demo-a`: в сегменте нет encoded slash и origin.
Ingress достаточно существующего маршрута для всех подпутей точки входа.
404 отсутствующего feature-MFE теперь получает серверный прокси, а не браузер.
Служебный путь работает как при сохранении префиксов ingress, так и при их
снятии: логический mount дочки содержится в отдельном сегменте URL.

Плагин подключён к runtime точки входа и зарегистрирован глобально до загрузки
дочерних контейнеров. Новые совместимые Federation runtime наследуют его;
ссылки зависимостей в snapshots также переписываются для preload.
Дочки и внучки не требуют установки пакета или пересборки ради плагина.
Проверена цепочка с MF 2.9.4; старые несовместимые runtime и экземпляры,
созданные до регистрации плагина, автоматически не охватываются.

При стандартном `assetPrefix: auto` remoteEntry, CSS, чанки и `appUrl` дочерних
МФЕ остаются внутри того же прокси. Каждый МФЕ выбирает feature/default
независимо от родителя. Отдельно открываемой точке входа нужны обе части.

## Как выбирается источник

Каждый GET/HEAD обычного gateway manifest заново проверяет feature по
публичному origin. Только при 404 модуль запрашивает путь без deployment-префикса.
Появившийся feature подхватывается при новой загрузке страницы без перезапуска
точки входа. Query и credentials индивидуальны; ответы manifest — no-store.

Для `metaData.publicPath: auto` прокси возвращает publicPath внутри своего mount
с выбранным источником, например:

```text
.../L2RlbW8tYQ/mf-manifest.json                  → новый выбор
.../L2RlbW8tYQ/__chef_source/feature/static/js/… → только feature
.../L2RlbW8tYQ/__chef_source/default/api        → только default
```

Remote entry, preload, CSS, async JS и appUrl используют выбранный путь.
Старая страница продолжает обращаться к прежнему upstream, новая может выбрать
feature. Такие URL работают на любой реплике, не требуют общего реестра и
никогда не переключаются по 404 ресурса/API/manifest. Выбор источника не хранит
старые файлы при передеплое самого upstream — их доступность обеспечивает деплой.

Обращение к обычному gateway API/assets без выбора источника сначала проверяет
manifest. При наличии auth routing-cookie эта повторная проба не нужна.
API отправляется ровно один раз; его статус не запускает fallback. HEAD manifest
проверяется через upstream GET и возвращает только заголовки.
Явные publicPath/getPublicPath старых сборок и server.publicUrl автоматически не
переназначаются: поддержка ресурсов через выбранный gateway требует auto.

## Внешний адрес и ingress

Origin определяется по `X-Forwarded-Host` и `X-Forwarded-Proto`, если ingress
их передал; для отсутствующих полей используется URL входящего запроса.
Поддерживаются HTTP/HTTPS, явный порт и IPv6. Несколько значений через запятую
и некорректный адрес отклоняются. Реестры разных origins изолированы.

Это режим за доверенным ingress: он должен проверять публичный Host и
перезаписывать forwarded-заголовки, не пропуская произвольные значения клиента.
Без такой границы недоверенный Host может изменить адрес исходящего запроса.
Ingress должен сохранять внешний origin хотя бы одним из указанных способов;
внутренний адрес контейнера не позволяет автоматически узнать публичный сайт.

Существующие feature-MFE и обычный стенд должны быть доступны точке входа
по публичным адресам. Forwarded-заголовки в upstream не копируются; маркер
внутренних запросов предотвращает повторный проход через служебный gateway.
Модуль не создаёт маршруты ingress и не ищет внутренние адреса сервисов.

## Совместимость с серверным режимом

Можно по-прежнему подключить только `server.modules`. В этом режиме первый
manifest обслуживает штатный локальный handler, а 404 запускает запрос на
обычный стенд. Если ingress уже снял deployment-префикс, используется оставшийся
путь. HEAD остаётся локальному handler. В этом server-only режиме выбор
сохраняется до остановки процесса; повторный feature-first и source-bound URLs
относятся к gateway с runtime-плагином. Для server-only режима сохраняется
ограничение: запрос отсутствующего МФЕ должен дойти до сервера с модулем.
Если ingress сам завершает его ответом 404, модуль его не увидит.

```text
Браузер: /feature-42/demo-layout/mf-manifest.json
Chef:    /demo-layout/mf-manifest.json → штатный обработчик: 404
Fallback: <публичный origin>/demo-layout/mf-manifest.json
```

Неизвестные API/assets, корневой `/mf-manifest.json` локального приложения
(также после удаления deployment) и служебные пути остаются штатному серверу.
Runtime-плагин направляет вложенные MF-загрузки внутрь существующего mount
точки входа и снимает необходимость catch-all ingress для отсутствующих МФЕ.

## Авторизация и cookies

Authorization и Cookie передаются в same-origin feature/default upstream для
manifest, ресурсов, API и подключения WebSocket. Host, Proxy-Authorization и
hop-by-hop/forwarded заголовки не копируются. Сервер не следует redirect и не
отправляет credentials внешнему IdP.

HTTP Set-Cookie возвращаются отдельными заголовками, включая ответы 401/403,
redirect и удаление cookies через Max-Age/Expires. Path=/ сохраняется; Path
upstream МФЕ и его API переводится в соответствующий внешний путь прокси.
При strip ingress учитывается стандартный CHEF_APP_PREFIX. Domain, HttpOnly,
Secure, SameSite, Partitioned и дополнительные атрибуты не изменяются.
Cookie корня МФЕ остаётся на общем mount; cookie подпути получает Path для
обычного и выбранного gateway URL, включая Max-Age=0/Expires при logout.
Redirect внутри mount upstream также остаётся за прокси; внешние IdP не меняются.

Для продолжения auth redirect до первого успешного manifest прокси выдаёт
служебную HttpOnly-cookie `__chef_feature_route` на 30 минут. Она содержит
только маршрут feature/default, origin, mount и срок действия; не содержит
credentials, не отправляется upstream и удаляется после успешного manifest.
Маршрут переносим между репликами, поэтому login не повторяет manifest-пробу
и не обновляет одноразовый challenge. На HTTPS cookie использует Secure и
SameSite=None для cross-site POST callback; на HTTP — SameSite=Lax.
Cookie — недоверенная подсказка маршрутизации, не разрешение на доступ:
сервер вычисляет только один из двух допустимых same-origin upstream,
а авторизацию каждого запроса по-прежнему проверяет upstream.

Set-Cookie из WebSocket handshake общий WS-транспорт не возвращает;
сессию следует установить обычным HTTP-запросом до подключения WebSocket.

Ранее установленная cookie с Path другого приложения не попадает в запрос
прокси — браузер её не отправляет. Перенос Path возможен только для Set-Cookie,
полученного через прокси: потребуется вход через новый путь либо общая session
cookie с подходящим Path. Прокси не читает HttpOnly-cookie из JavaScript.

## Ошибки и ограничения

- 401/403/429/5xx feature не запускают fallback; статус и auth-заголовки
  возвращаются этому пользователю. Redirect также возвращается клиенту без
  серверного перехода. HTML с 200 и неполный MF manifest дают 502.
  Если обычный manifest тоже отсутствует, ответ — 404.
- Обычный gateway manifest выбирает источник при каждом запросе; ответ и
  credentials индивидуальны. Выбранный путь содержит только feature/default,
  произвольный upstream через URL задать нельзя. Query сохраняется.
  Условные заголовки и Range убираются из запроса manifest для полной проверки.
- Внешние entry/CDN, `server.publicUrl` в обход gateway, hardcoded fetch и
  custom manifest filename автоматически не перехватываются. В manifest
  меняется только auto publicPath; JS не переписывается. Ожидается общий mount
  ресурсов/API приложения. Собственные отдельные версии runtime должны
  поддерживать глобальные MF-плагины.
- Служебный прокси не выполняет локальные route-hooks точки входа; защита
  запросов принадлежит ingress/upstream. В старом серверном режиме до выбора
  источника выполняются штатные hooks feature manifest. Нативные Bun routes
  могут обходить перехват: не назначайте их на служебный gateway-путь.
- Gateway не хранит общий выбор источников; sticky routing для него не нужен.
  Legacy server-only сохраняет выбор в памяти, поэтому для него несколько реплик
  требуют согласованного rollout или sticky routing.
- Manifest ограничен 2 MiB, одновременно выполняется не более 16 manifest-запросов.
  Общего кеша тел/заголовков нет. Legacy реестр ограничен 1024 MFE; переполнение
  даёт 503 без вытеснения источников. Ошибочные проверки можно повторять.
- Выбор источника ограничен 30 секундами. Остановка сервера прерывает ожидание
  даже не учитывающего сигнал локального handler, отменяет чтение manifest
  и закрывает WebSocket. Внешний ingress и Windows/Linux проверяются
  отдельно от локального macOS-прогона.
