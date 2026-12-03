# Единая адресация приложения

> Последующее уточнение: [полный dev-прокси](2026-12-03-full-dev-remote-proxy-design.md)
> заменяет opt-in API в dev автоматическим transport для объявленных remotes.
> Контракт build не меняется.

> Последующее уточнение: runtime-конфиг теперь приходит внутри JS через
> getRuntimeConfig; разделы ниже о JSON endpoint/loadRuntimeConfig — исторические.
> Приоритетный [контракт](2026-12-03-embedded-runtime-config-design.md) не меняет appUrl.

Статус: согласован пользователем 2026-12-03; реализован, полный локальный pnpm check пройден.

## Задача и выбранный подход

Фронт должен обращаться к собственному серверу одинаковым кодом в dev,
за ingress и в feature deploy. Статика, runtimeConfig и адреса API не должны
требовать дублирования пути в output.assetPrefix и PUBLIC_APP_PATH.
Соседние и вложенные remotes сохраняют собственные адреса.

Пользователь выбрал унификацию всего контракта, а не только новый helper.
Детали ниже согласованы перед реализацией.

Рассмотрены:

1. Только appUrl поверх текущих настроек. Небольшое изменение, но оставляет
   разные правила для статики, Elysia и feature deployment.
2. Единая модель адреса приложения и преобразование на границе сервера.
   Выбран этот подход: одна настройка внешнего префикса приложения обслуживает
   HTML, клиентские URL и runtimeConfig; общий префикс стенда остаётся отдельным.
3. Определение адреса по location страницы. Не подходит: remote выполняется
   внутри чужой страницы, включая вложенные remotes и другой origin.

## Координаты и правила

- B = basePath: внутренний mount приложения, который доходит до Chef.
  По умолчанию пустой. В новом контракте охватывает frontend, пользовательские
  маршруты Elysia и служебные endpoints приложения.
- A = CHEF_APP_PREFIX: внешний префикс одного приложения, снимаемый ingress.
  Читается при запуске dev/preview/standalone, по умолчанию пустой.
- D = CHEF_DEPLOYMENT_PREFIX: внешний общий префикс feature-стенда, также
  снимаемый внешним роутером. Существующее имя и назначение сохраняются.

Публичный mount приложения равен D + A + B. Внутренний mount равен B.
Компоненты нормализуются по единым правилам путей; совпадающие имена сегментов
не являются основанием для эвристического удаления префиксов.
Приложение не определяет A или D по Forwarded/X-Forwarded-* либо URL страницы.

При снимающем префикс ingress достаточно B="" и A="/demo-shell".
При сохраняющем префикс ingress используется B="/demo-shell", A="".
При нестандартном вложенном mount допустимы непустые A и B одновременно.
Не нужно автоматически менять смысл настроек по target: Kubernetes сам
по себе не доказывает наличие или тип rewrite.

| Сценарий           | B           | A           | D           | Публичный API                      | Входящий путь Chef      |
| ------------------ | ----------- | ----------- | ----------- | ---------------------------------- | ----------------------- |
| Локально           | пусто       | пусто       | пусто       | /backend-env                       | /backend-env            |
| Ingress strip      | пусто       | /demo-shell | пусто       | /demo-shell/backend-env            | /backend-env            |
| Ingress preserve   | /demo-shell | пусто       | пусто       | /demo-shell/backend-env            | /demo-shell/backend-env |
| Feature + strip    | пусто       | /demo-shell | /feature-42 | /feature-42/demo-shell/backend-env | /backend-env            |
| Feature + preserve | /demo-shell | пусто       | /feature-42 | /feature-42/demo-shell/backend-env | /demo-shell/backend-env |

Для первого, второго и четвёртого сценариев используется одна и та же сборка
с B="". A и D при build в неё не встраиваются.

## Пользовательский API

```ts
import { appUrl, loadRuntimeConfig } from "@micro-chef/runtime";

const response = await fetch(appUrl("/backend-env"));
const configuration = await loadRuntimeConfig();
```

appUrl(path: string): string возвращает абсолютный HTTP(S) URL относительно
публичного mount собственной сборки. Абсолютный результат сохраняет origin
remote, когда host находится на другом origin. Начальный / у path обозначает
корень приложения, а не корень сайта. Query, fragment и завершающий слеш
сохраняются; абсолютные входные URL, //, dot-segments, обратный слеш и опасные
кодированные варианты отклоняются с безопасной русской диагностикой.

loadRuntimeConfig() использует тот же resolver для /chef-runtime.json.
Его явный аргумент URL сохраняет существующую семантику и приоритет.
Кеширование остаётся по полному URL, включая origin и mount.

deploymentPath остаётся helper для путей от корня всего стенда: он добавляет
только D. appUrl не вызывает deploymentPath поверх уже вычисленного публичного
mount, иначе feature-префикс задвоится.

## Владение адресом и CDN

Стандартный resolver использует publicPath собственной Rspack-сборки с auto:
он отражает реально загруженный entry, включая origin, A, B, D и адрес dev proxy.
URL не вычисляется с помощью dirname произвольного JS-файла: учитывается
publicPath, который сборщик уже вычисляет с учётом каталогов chunks.
Remote не читает адрес приложения из meta-тега host. HTML не нужен для appUrl
и автоматического loadRuntimeConfig.

Контекст адреса принадлежит отдельной сборке. Его нельзя хранить в общем
Symbol.for или singleton, общий контекст D остаётся отдельным механизмом.
Автоматический режим требует отдельной копии @micro-chef/runtime на сборку,
как уже требуется loadRuntimeConfig. Chef должен явно отклонять его включение
в federation.shared вместо молчаливого обращения remote к серверу host.
Сценарии обхода через нативную MF-конфигурацию входят в проверку инвариантов.

Для CDN, не обслуживающего Elysia, предлагается явный server.publicUrl в
chef.config.ts: публичный mount API и runtimeConfig, независимый от assets.
Это build-time настройка, закреплённая за своей сборкой. Относительный от
корня путь дополняется только D и разрешается на origin страницы; абсолютный
HTTP(S) URL используется без изменения и без автоматического feature-префикса.
Для относительного override с D требуется существующий deployment bootstrap;
без него нельзя молча предполагать обычный стенд. Абсолютный override работает
без документа и bootstrap. Credentials, query и fragment в базе запрещены.
Автоматический режим остаётся стандартом, переопределение не нужно для ingress.

Если итоговый assetPrefix явно отличается от auto, а server.publicUrl отсутствует,
appUrl и loadRuntimeConfig() без аргумента дают явную ошибку до запроса.
Само размещение статики на CDN остаётся допустимым без API. Явный аргумент
loadRuntimeConfig(url) продолжает работать. Это правило также применяется
к override через rsbuild.configure и нативные hooks: конечный publicPath
не может незаметно стать адресом API. Диагностика объясняет, что нужно задать
server.publicUrl или передать явный URL загрузчику.

Runtime-смена отдельного API origin при неизменном CDN без доступного bootstrap
не входит в этот этап: для неё нужен отдельный канал передачи конфигурации.
Внешние API, не являющиеся сервером приложения, по-прежнему используют свои URL.

## HTML, статика и federation

Для стандартного output.assetPrefix="auto" Chef готовит публичные URL
собственных стартовых assets из D + A + B. Runtime chunks и MF manifest
сохраняют auto и origin entry. Файлы JS/CSS не переписываются при запуске.
HTML отдаётся с no-store при runtime-подстановках; disk artifacts неизменны.

Подстановка A относится только к assets текущего приложения. Принадлежность
ресурсов определяется сборочным контрактом, а не предположением, что любой
root-relative script/link в HTML принадлежит приложению. Авторские ссылки,
public assets, fetch и CSS url(/...) автоматически не переписываются;
для прикладных URL используются appUrl или deploymentPath по назначению.

Явный output.assetPrefix — расширенный override адреса assets (например CDN),
а не способ задать mount приложения. Он не меняет server.publicUrl и API.
Явные адреса не получают A или D автоматически; соответствие размещению
обеспечивает приложение. Старый workaround с фиксированным assetPrefix
не входит в обещание переносимости одной сборки между feature-префиксами.

Root-relative federation entries дополняются только D. A хоста никогда
не добавляется к entry соседнего remote. Абсолютные entries сохраняются.
Каждый remote при автоматическом appUrl использует адрес собственной сборки.

Пример: shell запущен с A=/demo-shell, layout — с A=/demo-layout, у обоих
D=/feature-42. Shell загружает /feature-42/demo-layout/mf-manifest.json.
Вызов appUrl('/backend-env') внутри layout идёт на
/feature-42/demo-layout/backend-env, внутри shell — на
/feature-42/demo-shell/backend-env.

Feature deploy без копии layout не получает автоматического fallback.
Для намеренного обращения к обычному стенду используется абсолютный entry;
appUrl этого remote должен следовать фактическому адресу entry, а не D host.

## Сервер, proxy и совместимость

Пользователь объявляет маршрут Elysia /backend-env относительно приложения.
Chef монтирует пользовательское приложение под B. Это намеренное изменение
для непустого basePath: раньше B распространялся на статику/runtimeConfig,
но не на пользовательские маршруты. При B="" поведение не меняется.
Нельзя дважды добавлять B в пользовательских route/group. Возврат экземпляра
Elysia, hooks, ошибки и WebSocket-маршруты должны работать после монтирования.
Семантика prefix пользовательского экземпляра должна быть явной: это вложенный
путь внутри приложения; конфликт со служебным endpoint проверяется после mount.

Существующие backends.from и resourceProxies остаются явными путями от корня
входящего сервера. Их не перемонтируют молча: они могут обслуживать несколько
веток и не относятся автоматически к B. Вызов appUrl('/api/...') соответствует
backends.from=B+'/api'; при B="" это /api. Сохраняются longest-prefix,
query, streaming, WebSocket upgrade и приоритет пользовательских маршрутов.

Текущий resource proxy намеренно поддерживает только GET/HEAD, не пересылает
request credentials и удаляет Set-Cookie. Его нельзя молча превратить в proxy
API. Для appUrl через dev/prod remote proxy нужен отдельный серверный маршрут
и явное подключение этого режима проектом. Targets остаются объявленными
remotes; URL клиента не определяет произвольный upstream. Серверный маршрут
поддерживает методы/body/query и WebSocket. Передача Cookie/Authorization
и Set-Cookie требует отдельного явного разрешения, простое объявление remote
такого разрешения не даёт. Без серверного маршрута нужен явный server.publicUrl
для прямого доступа с CORS; автоматический appUrl не должен возвращать адрес
read-only proxy и создавать видимость работающего API. Конкретная форма
опционального API proxy и согласование адреса с runtime делегируются плану;
они не должны менять существующее безопасное поведение asset proxy.

Новый внешний A не меняет внутренние адреса: ingress по-прежнему отвечает
за снятие A и D. Chef не пытается определить по одному запросу, сняты ли они.
Известные редиректы Chef и HMR должны учитывать A + D; пользовательские
Location, Cookie Path/Domain и прикладные redirects автоматически не меняются.

## Границы реализации и миграция

Core не получает знания о URL, Rsbuild или HTTP. CLI владеет пользовательской
схемой; server — общими типами и проверками; Elysia — mount/HTML/runtime env;
Rsbuild — publicPath и контрактом собственных assets; runtime — resolver;
MF-плагин — адресами remotes и проверкой несовместимого shared.

Для ingress strip миграция: оставить basePath пустым, удалить PUBLIC_APP_PATH,
вернуть output.assetPrefix="auto", задать CHEF_APP_PREFIX при запуске сервера.
CHEF_DEPLOYMENT_PREFIX задаётся только для общего feature-стенда. Фронт переходит
на appUrl('/...'), Elysia оставляет логические маршруты без внешних префиксов.

Для preserve: сохранить basePath и убрать его ручное повторение в маршрутах
Elysia. A пустой. Эта миграция должна быть явно описана как изменение контракта,
без скрытых эвристик, aliases или автоматического распознавания старой схемы.
README остаётся кратким; DEPLOYMENT, SERVER, RUNTIME-CONFIG, основной дизайн
и STATUS обновляются вместе с реализацией, не выдают проект за готовый заранее.

## Проверки и завершение

- Unit: нормализация, безопасное соединение URL, origin, query/fragment,
  malformed/encoded пути, отдельные контексты сборок, отсутствие двойного D.
- Конфигурация: схемы/пресеты/transformers, server.publicUrl, shared runtime,
  env запуска без утечек и без встраивания A/D в build.
- Интеграции: strip/preserve, root/non-root B, пользовательские Elysia hooks
  и WebSocket, API GET/POST/body/query, служебные endpoints, backends и redirects.
- Chromium: один build в root и под двумя feature-префиксами; shell → layout →
  вложенный remote без HTML; собственные API и runtimeConfig каждого; другой
  origin, deep navigation, CSS/chunks, HMR, dev и production resource proxy.
- CDN с отдельным API и явным override; абсолютный remote обычного стенда
  внутри feature host; отказ при недоступном контексте вместо скрытого fallback.
- Полный pnpm check, отдельный code-simplifier и финальный craftsmanship/diff
  review. Windows остаётся неподтверждённой до Windows CI.

Документ утверждён перед реализацией. Технические предположения о монтировании
Elysia и publicPath проверены по закреплённым зависимостям и браузерным тестам.
Итоговое ревью уточнило инвариант: сегмент `__chef` зарезервирован для внутренних
proxy URL; он отклоняется в basePath (включая native server.base), внешних
префиксах и объявленных remote entry. Иначе автоматический resolver не может
однозначно отличить прямое приложение от проксированного.

## Ревью проекта

Независимый builder-check выявил неоднозначность CDN без server.publicUrl.
Она устранена явным отказом автоматического resolver при assetPrefix не auto;
явные URL и размещение статики без API остаются допустимыми. Результаты
реализации, итогового code review и проверок записаны в STATUS.md.
