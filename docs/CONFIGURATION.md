# Пресеты и преобразование конфигурации

## Итоговая конфигурация и каталог сборки

Форма конфигурации и пресетов, а также значения, не заменяемые командными
флагами, проверяются до setup плагинов. Затем CLI
регистрирует команды, разбирает их параметры и один раз разрешает итоговые
значения: defaults → пресеты → проект → configTransformers → CLI overrides.
Полная проверка значений и output выполняется после overrides, поэтому
`--out-dir` может заменить неподходящий каталог из конфига. Параметры сторонних
команд не переопределяют настройки встроенных build/dev/preview.

`output.dir` — вложенный каталог внутри root, отличный от root и не содержащий
app.entry. `.git`, `.hg`, `.svn`, `node_modules` и их подкаталоги запрещены,
включая ссылки на них. Нативные настройки не могут менять корень output.
Итоговые пути клиентских файлов проверяются перед записью: только внутри
output и без пересечений с путями серверного артефакта. Вложенные каталоги
JS/CSS остаются настраиваемыми. [Резервы provider](SERVER.md#серверный-chef-плагин).

До очистки каталога `chef build` проверяет, что в нём нет выбранного файла
конфигурации и входных файлов серверного провайдера. Для Elysia это
`server.modules` и локальный `chef.server.ts`. Копируемые каталоги
`server.publicDir` не должны пересекаться с output. Проверка учитывает ссылки.
Выделяйте под сборку отдельный каталог. Проверка известных входов не охватывает
все транзитивные импорты и произвольные файлы проекта.

## Имена контейнеров Federation

Внутреннее имя постоянно нормализуется по прежним правилам Micro Arch:
`@my-team/my-app` → `my_team_my_app`. Начальный `@` удаляется, `/` и все `-`
заменяются на `_`; перед цифровым scope добавляется `_`. Нового поля
конфигурации нет. Scoped-импорты, manifest URL и proxy paths сохраняются.
Build, dev и `types` отклоняют коллизии нормализованных имён приложения
и его remotes. [Переход с hex-имён](DEPLOYMENT.md#имена-контейнеров-module-federation).

## Адреса dev и production

```ts
export default defineConfig({
  app: { scope: "demo", name: "shell" },
  dev: { host: "localhost", port: 3000 },
  server: { host: "0.0.0.0", port: 8080 },
});
```

`dev.host/port` используются только командой `chef dev`.
`server.host/port` сохраняются при `chef build` в production-артефакте;
`chef preview` и standalone запускаются с адресом этой сборки. Изменение
`server` после build не меняет адрес готового артефакта.

Обе секции независимо получают `host: "localhost"`, `port: 3000`.
Пропущенные поля `dev` не наследуют значения из `server`. `dev` принимает
только `host` и `port`; `server.options`, `headers`, `modules` и `publicUrl`
остаются общими. Порт — целое число от 1 до 65535; занятый порт вызывает
ошибку без автоматического выбора другого.

`chef dev --host/--port` переопределяет только адрес разработки;
`chef preview --host/--port` — адрес запуска готовой сборки. Выбор секции
зависит от команды: `chef dev --mode production` использует `dev`,
а `chef build --mode development` сохраняет `server`.

Миграция: если `server.host/port` раньше задавали адрес разработки, добавьте
эти значения в `dev`. Для одинакового адреса dev и production укажите его
в обеих секциях. Это явное изменение контракта до публикации пакетов.

## Адреса приложения

`basePath` — внутренний mount приложения для static, пользовательских Elysia
маршрутов, runtime config и прокси remotes; по умолчанию корень. Runtime env
`CHEF_APP_PREFIX` и `CHEF_DEPLOYMENT_PREFIX` задают снимаемые ingress внешние
префиксы приложения и окружения соответственно. Сегмент `__chef` зарезервирован
для внутренних маршрутов и не допускается в mount или этих env.

`server.publicUrl` — необязательный публичный mount сервера: абсолютный HTTP(S)
URL или путь от корня сайта. Он нужен при CDN/неавтоматическом assetPrefix;
query, fragment и credentials не допускаются. Root-relative значение получает
общий feature-префикс из контекста страницы. `appUrl` использует этот адрес;
поле не переносит маршруты сервера. `getRuntimeConfig` читает настройки из JS
своей компиляции и не зависит от URL сервера.

Объект `federation.remotes` принимает `serverProxy: { credentials?: boolean }`.
В dev HTTP/WebSocket proxy API каждого объявленного remote включён автоматически,
credentials передаются по умолчанию; `credentials: false` отключает их.
В `build --proxy-remotes` это поле включает proxy API, credentials по умолчанию
не передаются, а без поля прокси ресурсов остаётся GET/HEAD.
`@micro-chef/runtime` в `shared` запрещён.
Схема размещения, примеры и миграция — [DEPLOYMENT.md](DEPLOYMENT.md).

## Runtime-плагины Federation

`federation.runtimePlugins` принимает список путей к модулям или пар
`[путь, options]`. Путь может быть относительным (`./src/runtime.ts`),
абсолютным или именем установленного npm-пакета, включая его export subpath.
Ссылки разрешаются относительно root приложения, в том числе в пресетах;
для файла внутри пакета пресета передайте абсолютный путь из самого пресета.
Разрешение не исполняет модуль; его default export — фабрика runtime-плагина MF.

```ts
export default defineConfig({
  app: { scope: "demo", name: "shell" },
  federation: {
    runtimePlugins: [
      "./src/federation-runtime.ts",
      ["@example/federation-plugin", { enabled: true }],
    ],
  },
});
```

Chef сначала подключает встроенный deployment-плагин, затем development-sharing
для `chef dev` в development и пользовательские плагины в указанном порядке.
Пустой список по умолчанию ничего не добавляет. В пресетах список заменяется
целиком; `[]` очищает унаследованные пользовательские плагины, но не встроенные.
Плагины входят в клиентскую сборку и работают в dev и после build; preview
использует готовую сборку. Для изменения списка нужна пересборка или перезапуск dev.

Options передаются фабрике через JSON. Chef проверяет объект параметров
до копирования настроек и после каждого трансформера. Циклические ссылки,
функции, `undefined`, `BigInt`, `NaN` и `Infinity` недопустимы.
Не включайте секреты в клиентские параметры.
Это контракт Module Federation, отдельный от Chef-плагинов и
Rsbuild-плагинов. `rsbuild.configure` для подключения не требуется.

## Пресеты

Пресет — часть `chef.config.ts`: настройки приложения, сервера, MF,
`plugins` и `configTransformers`. `definePreset` сохраняет типизацию объекта.
Проект выбирает один `preset`. Пресет может наследовать одного родителя через `extends`.

```ts
import {
  createDefaultPreset,
  defineConfig,
  definePreset,
} from "@micro-chef/cli";
import { resolveBackends } from "./infrastructure";

const company = definePreset({
  extends: createDefaultPreset(),
  app: { scope: "company" },
  configTransformers: [
    async (config, context) => ({
      ...config,
      backends: await resolveBackends(config.backends ?? [], {
        mode: context.mode,
        signal: context.signal,
      }),
    }),
  ],
});

export default defineConfig({
  preset: company,
  app: { name: "catalog" },
  backends: [{ from: "/api/catalog", to: "https://{{API_HOST}}/api/v1" }],
});
```

`resolveBackends` — ваш модуль. Источник значений, синтаксис шаблонов,
выбор окружения и обработка неизвестных имён определяются им. Отдельный сервер
для работы механизма не требуется. Получение значений из Kubernetes или другой
репы в Chef не встроено.

Без `preset` используется `createDefaultPreset()`: Rsbuild, Elysia и MF.
Явный `preset` полностью заменяет неявный стандартный; `preset: {}` отключает его.
Собственный пресет без `extends` не наследует стандартный автоматически.
Для дополнения стандартного набора задайте `extends: createDefaultPreset()`.

Цепочка может состоять из нескольких пресетов:

```ts
const product = definePreset({ extends: company, server: { port: 4000 } });
export default defineConfig({ preset: product, app: { name: "catalog" } });
```

Пресет должен быть обычным объектом настроек; Promise и экземпляры классов
не поддерживаются. Циклы и неверные родители отклоняются до трансформеров и setup.
Ошибка содержит путь, например `preset.extends.server.port`, без входных значений.
Плагины добавляются, дубликаты id остаются ошибкой; замены родительского плагина нет.
Вложенные данные настроек копируются перед трансформерами: изменения не затрагивают
родительский пресет, который может использоваться несколькими проектами. Экземпляры
плагинов и функции сохраняют идентичность.

`createDefaultPreset({ federation: false })` задаёт значение в пресете;
следующие слои могут его переопределить.

## Правила композиции

Приоритет: defaults → дальний родитель → потомки → конфиг проекта → трансформеры →
явные CLI overrides. `undefined` не стирает предыдущее значение.

| Поле                                                        | Правило                                                                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `app`, `dev`, `server`, `output`, `rsbuild`                 | Объединение известных полей на одном уровне; последнее значение побеждает            |
| `federation`                                                | Такое же объединение; `false` сбрасывает секцию, следующий объект включает её заново |
| `attributes`, `basePath`, `backends`                        | Замена целиком                                                                       |
| `federation.exposes`, `remotes`, `shared`, `runtimePlugins` | Замена целиком, без рекурсивного merge                                               |
| `plugins`, `configTransformers`                             | Конкатенация от родителя к потомку, затем проекта                                    |

Callback-поля сборки, например `rsbuild.configure`, заменяются последним заданным
callback. Chef не составляет цепочку обработчиков автоматически.

## Заголовки ответов

Общие `server.headers` задаются как `{ "Header-Name": { value: "value", inherit: true } }`.
`inherit` обязателен для каждого заголовка: `true` включает его в ответы
backend, `false` оставляет только в общем наборе сервера. Backend задаёт
собственные строковые значения в `backends[].headers`, с приоритетом над общими.
`value: null` удаляет заголовок, включая встроенные defaults; у backend это
`"Header-Name": null`. Удаление наследуется по тем же правилам. Ограничения
транспортных заголовков, валидаторов и CSP описаны в [SERVER.md](SERVER.md).
Словарь `server.headers` заменяется целиком при композиции пресетов.
Пример, области действия и ограничения — [заголовки ответов](SERVER.md#заголовки-ответов).

## Атрибуты фронтов и бэкендов

Для общих метаданных задайте необязательный `attributes` в корне конфига.
У `app`, объектов `federation.remotes` и элементов `backends` есть свои словари.
Chef не копирует в них глобальные атрибуты. Значения одноимённых ключей
могут различаться.

```ts
export default defineConfig({
  attributes: { channel: "beta" },
  app: {
    scope: "demo",
    name: "shell",
    attributes: { team: "catalog" },
  },
  federation: {
    remotes: [
      {
        name: "@demo/widgets",
        attributes: { service: "widgets", region: "eu" },
      },
    ],
  },
  backends: [
    {
      from: "/api",
      to: "http://localhost:8080",
      attributes: { service: "catalog-api", region: "eu" },
    },
  ],
});
```

Ключи и значения — строки, включая пустые; пробелы сохраняются.
Числа, boolean, null, массивы и вложенные объекты не допускаются и не приводятся
к строкам. В объекте remote обязательно только `name`. Без `entry` используется
тот же путь, что и для строковой формы. В примере это `/demo-widgets/mf-manifest.json`.
Явный `entry` или значение из трансформера заменяет этот путь.

Пресет может задавать атрибуты. Для `attributes` и `app.attributes` действует
одно правило. Явный словарь заменяет соответствующий родительский целиком,
`{}` очищает его, отсутствие поля или `undefined` сохраняет унаследованное
значение. Массивы `backends` и `federation.remotes` по-прежнему
заменяются целиком вместе с атрибутами их элементов.

В трансформере из `configTransformers` значение `config.attributes?.channel`
в этом примере равно `"beta"`. В обработчике команды и в `rsbuild.configure`
оно доступно через `context.config.attributes?.channel`.

Например, трансформер может вычислять адрес по имени сервиса:

```ts
const resolveServices: ChefConfigTransformer = (config) => ({
  ...config,
  backends: config.backends?.map((backend) => {
    const service = backend.attributes?.service;

    return service ? { ...backend, to: `http://${service}:8080` } : backend;
  }),
});
```

Тип `ChefConfigTransformer` импортируется из `@micro-chef/cli`.
В обработчике команды с `CommandContext<ResolvedChefConfig>` атрибуты доступны
через `context.config.app.attributes`, `context.config.backends[i].attributes`
и объектные элементы `context.config.federation.remotes` (при включённой
federation). Итоговые словари заморожены; для изменения настроек используется
ранний трансформер. В `rsbuild.configure` доступен `context.config.app.attributes`
и атрибуты бэкендов.

Атрибуты сами по себе не меняют маршрутизацию, заголовки или параметры MF,
не добавляются автоматически в клиентский bundle или MF manifest.
Атрибуты бэкендов сохраняются в серверном снимке сборки вместе с маршрутами.

Готовый [трансформер `overrideUrls`](../website/src/content/docs/reference/transformers.md#подмена-адресов-из-окружения)
из `@micro-chef/transformer-override-url` заменяет `backends[].to` и
`federation.remotes[].entry` по локальному `attributes.name`, когда задана
непустая переменная `CHEF_OVERRIDE_URL_{NAME}`. Подключается явно через
`configTransformers` в проекте или пресете.

## Порядок выполнения

1. Chef загружает локальные env, `chef.env.ts`, затем конфиг и вызывает его factory.
2. Проверяет структуру частей конфига и объединяет их с defaults.
3. Последовательно ожидает `configTransformers`. Каждый получает результат
   предыдущего и возвращает полный конфиг значений.
4. Проверяет значения, не заменяемые командными флагами. Проверяет граф
   плагинов и вызывает синхронные `setup`.
5. Разбирает параметры зарегистрированной команды, применяет явные CLI
   overrides, полностью проверяет результат и разрешает пути. Показывает
   справку или запускает handler.

Структура конфига и значения без CLI overrides проверяются до setup.
Итоговая проверка `dev.host/port`, `server.host/port` и `output.dir`
отложена до разбора команды: корректный флаг может заменить неподходящее
значение конфига или трансформера. Параметры сторонних команд не переопределяют
настройки встроенных build/dev/preview. Полное разрешение выполняется один раз;
конфигурация, доступная handler, заморожена.

Трансформеры выполняются один раз для каждой проектной команды, включая
build/dev/preview/types, сторонние команды, `chef help --project` и
`chef <command> --help`. Проектная справка поэтому тоже зависит от источника
значений. Глобальные `chef --help`, `chef help` и `chef --version` проект не загружают.

## Контракт трансформера

`ChefConfigTransformer` — sync/async функция `(config, context) => config`.
Она видит `ChefConfigValues` с применёнными defaults; обязательные поля
приложения ещё могут отсутствовать и должны появиться до конца цепочки.
`preset`, `extends` и `configTransformers` уже извлечены. Возвращать их нельзя: цепочка
фиксируется один раз, повторного раскрытия пресетов нет.

Можно менять обычные настройки, `plugins` и включение `federation`: setup ещё
не запускался. Итоговый набор плагинов проходит общие проверки id, apiVersion,
зависимостей, порядка и конфликтов команд. `federation: false` отключает MF-плагин,
но не скрывает ошибки его явной регистрации: дубликаты, неверный apiVersion и
отсутствующие зависимости остаются ошибками.
Экземпляры плагинов не замораживаются вместе с конфигом команды.

`ChefConfigTransformContext` содержит `root`, `configFile`, `command`, `mode`,
`target`, `signal`, `logger`. Режим по умолчанию для `dev` и `storybook` — `development`, для
остальных команд — `production`. `--mode staging` задаёт своё окружение.

Передавайте `signal` сетевому клиенту и закрывайте собственные ресурсы до
возврата. Chef проверяет отмену между трансформерами. Ошибка останавливает
запуск; диагностика называет номер и имя функции, но не печатает исходную
ошибку внешнего сервиса даже в debug. Собственные сообщения пишите через
`context.logger`, без секретов.

Свободные строковые поля адресов, путей и имён допускают шаблоны до итоговой
валидации. Поля с фиксированным набором значений, например
`federation.shared.react.shareStrategy`, сохраняют enum-типизацию: задайте
допустимое значение сразу или заполните поле внутри трансформера.

## Назначение сборки: target

`--target standalone|kubernetes` выбирает назначение независимо от command и mode.
Без параметра используется standalone. Target доступен во всех проектных командах,
включая справку, фабрике chef.config.ts, трансформерам и загрузчику chef.env.ts.
Публичные типы из `@micro-chef/cli` — `ChefTarget` и `ChefConfigContext`;
контексты трансформера и env loader расширяют ChefConfigContext.

```sh
chef build --mode staging --target standalone
chef build --mode staging --target kubernetes
```

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "shell" },
  configTransformers: [
    (config, { target }) => ({
      ...config,
      backends: [
        {
          from: "/api",
          to:
            target === "kubernetes"
              ? "http://api-service:8080"
              : "http://localhost:8080",
        },
      ],
    }),
  ],
});
```

Target не меняет режим компилятора, env-файлы или output.dir: эти настройки
по-прежнему определяют command/mode и конфиг. По умолчанию обе сборки пишут
в dist; при необходимости хранить их одновременно задайте разные --out-dir.
Неизвестный, отсутствующий после --target или повторный аргумент отклоняется.
Глобальный флаг target зарезервирован и недоступен для опций сторонних команд.

Backend-адреса вычисляются при build и сохраняются в артефакте. Target команды
preview доступен при чтении исходного конфига, но не заменяет адреса готовой сборки.
Standalone-сервер не читает target и не запускает трансформеры повторно.
Этот параметр не создаёт Kubernetes-манифесты и не выполняет деплой.

## Точка входа для Kubernetes

Если remote загружается только через Federation, подключите плагин в проекте
или общем пресете. Стандартный пресет сохраняет HTML.

```ts
import { defineConfig } from "@micro-chef/cli";
import { createKubernetesEntryPointPlugin } from "@micro-chef/plugin-kubernetes-entry-point";

export default defineConfig({
  app: { scope: "demo", name: "widgets" },
  plugins: [createKubernetesEntryPointPlugin()],
});
```

После успешной сборки `chef build --mode prod --target kubernetes` плагин
удаляет только корневой `index.html` из итогового каталога с учётом `--out-dir`.
Отсутствие файла допустимо. Вложенные HTML и манифесты остаются на месте.
При стандартном режиме `production` плагин пропускает удаление.

Чтобы оставить страницу и SPA-навигацию, укажите в корне конфигурации
`attributes: { "save-k8s-prod-entry-point": "true" }`. Учитывается только
строка `"true"` после трансформеров. Одноимённый ключ в `app.attributes`
на это решение не влияет.

## Production

Build сохраняет готовые backend URL, host, port и server.options в серверном артефакте.
Preview выполняет трансформеры текущего проекта, но URL прокси берёт из
готовой сборки; явные CLI host/port overrides сохраняют приоритет. Standalone
не запускает трансформеры или Chef-плагины. Для другого окружения нужна новая
сборка; изменение env при запуске не заменяет сохранённые значения.

Пользовательские серверные обработчики находятся в модулях `server.modules`
и необязательном `chef.server.ts`, общих для dev и production. Списки модулей
добавляются от родительского пресета к дочернему и приложению; локальный файл
подключается последним. `[]` ничего не добавляет, трансформер может заменить
итоговый список. Модули собираются вместе с импортами и замыканиями;
chef.config.ts не включается в серверный артефакт.
Трансформеры меняют данные `server.options`, которые обработчики получают как
`context.options`. Это JSON-объект без функций и циклов, заменяемый целиком
при композиции. Снимок глубоко заморожен в обоих режимах.

Модуль экспортирует `defineServer({ setup?, routes?, excludeAssets? })` из
`@micro-chef/cli/server`. `setup` настраивает реальный корневой Elysia, включая
middleware для frontend-ресурсов; `routes` регистрирует маршруты приложения
под `basePath`. Это runtime-код, а не второй build-конфиг.

Inline `server.configure` больше не поддерживается. Реконструкции функций
из результата трансформера и AST-проекции исходного конфига нет.
Пример и контракт отдельного модуля — [SERVER.md](SERVER.md).

## Переход со старого API

`presets: [base, custom]` заменяется цепочкой: в `custom` задайте `extends: base`,
а в проекте — `preset: custom`. `presets: []` заменяется на `preset: {}`.
Старое поле `presets` и массивы в `preset`/`extends` отклоняются.
Исторический `preset: [pluginA, pluginB]` заменяется на
`preset: definePreset({ plugins: [pluginA, pluginB] })`.
`ChefPreset` и результат `createDefaultPreset()` — объекты.
Вместо регистрации contributor через `chefConfigPoint` укажите функцию
в `configTransformers`. Старое поле и старый extension point удалены.

## Content Security Policy

`security.csp` управляет HTTP-заголовком CSP в dev, preview и standalone.
По умолчанию поле отсутствует и Chef не добавляет политику. `false` отключает
управляемую политику; `true` и `{}` включают ограничивающие defaults.

В стандартном сервере Elysia политика действует на все HTTP-ответы: frontend,
пользовательские маршруты из `chef.server.ts`, ошибки, редиректы и
backend-прокси. Если маршрут или upstream уже прислал CSP, Chef добавляет
общую политику рядом: браузер применяет обе, поэтому разрешения должны
удовлетворять каждой из них. Одинаковая политика повторно не добавляется.
`reportOnly` не отменяет существующую блокирующую CSP.

Для общей политики нужен стандартный режим Elysia с AOT-компиляцией.
При `aot: false`, `ELYSIA_AOT=false`, прямых Bun `serve.routes` или `serve.error`
Chef останавливает запуск с ошибкой: эти пути обходят обработку CSP.
Используйте маршруты Elysia и `onError`. Низкоуровневые ошибки Bun вне Elysia
(например, транспортные ограничения) этим слоем не обрабатываются.

```ts
export default defineConfig({
  app: { scope: "demo", name: "shell" },
  security: {
    csp: {
      reportOnly: false,
      directives: {
        imgSrc: ["'self'", "https://images.example.com"],
        scriptSrc: ["'self'", "https://scripts.example.com"],
        connectSrc: ["'self'", "https://api.example.com"],
      },
    },
  },
});
```

Это политика разрешённых источников (allowlist), не nonce/hash Strict CSP.
В production включены следующие defaults:

```text
default-src 'none'; script-src 'self'; script-src-attr 'none';
style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self';
object-src 'none'; worker-src 'none'; base-uri 'none';
form-action 'self'; frame-ancestors 'none'
```

Разрешены same-origin скрипты, CSS, картинки, шрифты, запросы и отправка форм.
Внешние источники, inline-скрипты/обработчики, eval, inline-стили, workers,
встраивание страницы и object заблокированы. Остальные загрузки ограничены
fallback-директивами CSP; `defaultSrc` не заменяет явно заданные defaults.
Для workers установлен отдельный запрет: иначе они наследуют `scriptSrc`.

Каждый указанный список **заменяет** соответствующую директиву. Пустой список
означает `'none'`; неуказанные директивы сохраняются. Чтобы запретить картинки
целиком, задайте `imgSrc: []`; чтобы разрешить data URL — добавьте `"data:"`
явно. Ключевые слова записываются с одинарными кавычками внутри строки:
`"'self'"`, `"'none'"`. Источники используют синтаксис CSP (включая явные
wildcard, схемы и порты); некорректные разделители, пробелы, управляющие
символы и сочетание `'none'` с другими источниками отклоняются.
Не-ASCII домены задавайте в punycode, пути — с URL-кодированием.

Поддерживаются `defaultSrc`, `scriptSrc`, `scriptSrcElem`, `scriptSrcAttr`,
`styleSrc`, `styleSrcElem`, `styleSrcAttr`, `imgSrc`, `fontSrc`, `connectSrc`,
`mediaSrc`, `workerSrc`, `childSrc`, `frameSrc`, `objectSrc`, `baseUri`,
`formAction`, `frameAncestors` и булевый `upgradeInsecureRequests`.
Последний по умолчанию выключен, чтобы локальный HTTP оставался доступным.
Публичные типы `CspOptions`, `CspDirectives`, `SecurityOptions` доступны из
`@micro-chef/cli` и `@micro-chef/server`.

Пресеты объединяют CSP по полям, а `directives` — по именам директив;
массивы источников заменяются. `undefined` не стирает унаследованное поле.
`false` отключает унаследованную политику, `true` сбрасывает её к defaults,
объект после отключения начинает новую политику без старых разрешений.
Объект `{}` поверх включённой политики сохраняет её директивы. Трансформеры
получают скомпонованный конфиг; разрешённые ими значения проходят валидацию.

`reportOnly: true` выбирает `Content-Security-Policy-Report-Only`:
браузер сообщает о нарушениях без блокировки. Автоматический сбор отчётов
и настройка reporting endpoint не входят в контракт.

В dev только не переопределённые пользователем директивы получают исключения:
`styleSrc` разрешает inline-стили для CSS HMR, `connectSrc` добавляет точный
WebSocket URL из итоговых настроек Rsbuild `dev.client` и сервера, включая native plugins.
Поддерживается placeholder порта `"<port>"`; разделители в пути HMR кодируются
для CSP. При явном `connectSrc` URL не вычисляется и список не расширяется.
Для нестандартного внешнего HMR-прокси/динамического URL задайте его источники
через `connectSrc`. `unsafe-eval` не добавляется: Rsbuild 2.3.6 по умолчанию
использует совместимый `cheap-module-source-map`. Пользовательский eval-devtool
или сторонний код с eval потребует изменения проекта или явного разрешения.
Dev-исключения не попадают в build; preview проверяет production-политику.

**CSP принадлежит странице host.** Код Module Federation remote подчиняется
политике host; CSP на сервере remote не расширяет разрешения host. Для общей
политики используйте `definePreset`. Домены manifest/скриптов/CSS автоматически
не разрешаются: при прямых cross-origin загрузках задайте `connectSrc`,
`scriptSrc` и нужные директивы ресурсов. Same-origin dev-прокси использует
`'self'`. Настройки CORS remote остаются отдельными.

Ручной CSP-заголовок в `rsbuild.configure` конфликтует с включённым
`security.csp`, независимо от регистра имени. Изменение/удаление управляемого
заголовка нативным hook проверяется перед компиляцией, перед сохранением
production-снимка и после запуска dev, включая поздние lifecycle hooks.
Ошибка запуска освобождает уже открытые ресурсы. Это проверка конфигурации,
не sandbox доверенных плагинов/серверных обработчиков. При `csp: false`
пользовательские заголовки не изменяются.

Политика сохраняется при build в серверном артефакте. Preview и standalone
используют этот снимок даже после изменения chef.config.ts или переноса dist.
Если HTML отдаёт отдельный nginx/CDN без Chef-сервера, выставите эквивалентный
HTTP-заголовок на нём; генерация ingress/nginx-конфигурации и meta CSP не входят
в эту функцию.

## React Scan

Встроенный Rsbuild backend включает `react-scan@0.5.7` только при одновременном
выполнении трёх условий: команда `chef dev`, итоговый режим сборщика
`development`, переменная `CHEF_REACT_SCAN` равна `1`. Без переменной, при
пустой строке или любом другом значении Scan выключен. Переменную можно задать
в окружении процесса, `.env`, `.env.<mode>` или `chef.env.ts`; она не публикуется
в клиентском env. Корневой `pnpm dev` передаёт флаг через Turborepo.

Пример `.env.development`:

```dotenv
CHEF_REACT_SCAN=1
```

Затем запустите `chef dev`. Дополнительная зависимость или импорт в коде
приложения не нужны. При custom mode, например `chef dev --mode staging`,
Scan работает, если итоговый режим Rsbuild остаётся development и флаг задан
в соответствующем окружении. `chef dev --mode production` отключает Scan.
Команды build и preview игнорируют флаг, включая `build --mode development`:
скрипт и код Scan не добавляются в production-артефакты.

Backend отдаёт локальный скрипт `static/js/react-scan.js` с учётом `basePath`
и вставляет блокирующий тег в начало HTML head, перед React и Module Federation.
CDN для загрузки скрипта не нужен. В микрофронтендах флаг включают у приложения,
HTML которого открывают в браузере: его Scan наблюдает React на всей странице.

CSP автоматически не расширяется. При `security.csp: true` панель работает,
а запрещённый blob worker заменяется отрисовкой на основном потоке. Версия
React Scan 0.5.7 также пытается проверить версию встроенного React Grab через
`https://www.react-grab.com/api/version`; публичного переключателя проверки
нет. Стандартная CSP блокирует запрос; без CSP он может отправляться, включая
origin страницы в Referer. В консоли браузера возможны сообщения CSP о worker
и этой проверке. Пользовательская политика, запрещающая необходимые Scan
стили или локальные скрипты, может ограничить его интерфейс.

Способ подключения основан на [инструкции React Scan для Rsbuild](https://github.com/aidenybai/react-scan/blob/main/docs/installation/rsbuild.md).
