---
title: Серверные модули
description: Общий сервер Elysia, setup и routes, наследование модулей и жизненный цикл dev и production.
sidebar:
  order: 1
---

Micro Chef запускает HTTP-сервер стандартным Elysia-провайдером. Он объединяет пользовательские обработчики, backend-прокси, ресурсы микрофронтендов и frontend. Для обычного приложения дополнительный серверный файл не нужен. Если требуется собственный API или middleware, создайте `chef.server.ts` в корне приложения.

## Минимальный сервер

`chef.config.ts` описывает адреса и сериализуемые данные:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  dev: { host: "127.0.0.1", port: 3000 },
  server: {
    host: "0.0.0.0",
    port: 8080,
    options: { serviceName: "catalog", version: "1" },
  },
});
```

`chef.server.ts` определяет поведение:

```ts
import { defineServer } from "@micro-chef/cli/server";

export default defineServer({
  setup(server) {
    return server.onAfterHandle(({ request, set }) => {
      if (new URL(request.url).pathname.endsWith(".woff2")) {
        set.headers["Timing-Allow-Origin"] = "https://portal.example.com";
      }
    });
  },
  routes(app, context) {
    return app.get("/api/version", () => ({
      service: context.options.serviceName,
      version: context.options.version,
    }));
  },
});
```

`chef dev` откроет порт 3000; собранный сервер — 8080. Значения `dev.host/port` и `server.host/port` независимы: обе секции по умолчанию содержат `localhost:3000`, наследования между ними нет. `--mode production` не заставляет dev использовать адрес production. Общие `server.modules`, `server.options` и `server.headers` применяются в обоих режимах.

В браузере используйте адрес собственной компиляции:

```ts
import { appUrl } from "@micro-chef/runtime";

const response = await fetch(appUrl("/api/version"));
const version = await response.json();
```

При `basePath: "/catalog"` маршрут из примера доступен по `/catalog/api/version`. Второй `/catalog` в `app.get` добавлять не нужно. Подробности внешних префиксов — в [размещении](../../deployment/prefixes/).

## Контракт `defineServer`

Default export — обычный объект с необязательными функциями `setup`, `routes` и `excludeAssets`.

Собранный сервер вызывает синхронный `excludeAssets(command)` один раз после регистрации маршрутов. Метод получает `"start"` или `"preview"` и возвращает массив путей относительно каталога сборки без начального слеша. Сервер исключает перечисленные файлы из раздачи. В dev этот метод не вызывается.

`setup` и `routes` могут быть асинхронными, изменять переданное приложение и возвращать `undefined` либо возвращать экземпляр Elysia. Остальные поля, старый `configure` и возврат произвольного объекта отклоняются.

Контекст обеих функций одинаков:

| Поле      | Содержимое                                                  |
| --------- | ----------------------------------------------------------- |
| `command` | `dev`, `preview` или `start` для standalone                 |
| `mode`    | Mode dev-команды или mode, сохранённый при production build |
| `logger`  | Общий Logger с действующим уровнем вывода                   |
| `options` | Глубоко замороженный снимок `server.options`                |

Пример асинхронной подготовки данных:

```ts
import { defineServer } from "@micro-chef/cli/server";

export default defineServer({
  async routes(app, context) {
    const greeting = await Promise.resolve("Каталог готов");

    return app.get("/api/status", () => ({
      message: greeting,
      mode: context.mode,
    }));
  },
});
```

Вызовы `listen` и `stop` принадлежат Chef. Модуль, сам запустивший сервер во время `setup` или `routes`, вызывает ошибку; частично открытые приложения останавливаются. Пользовательские `onStart` и `onStop` приложений из `routes` присоединяются к общему lifecycle.

## Общие middleware и локальные hooks

`setup` работает на общем корневом сервере до регистрации пользовательских routes и встроенного fallback. Размещайте здесь общие плагины, root middleware и параметры `serve`. Корень остаётся корнем даже при непустом `basePath`.

`routes` получает отдельное приложение. Его обычные локальные `onBeforeHandle`, `onAfterHandle` и другие route-hooks применяются к маршрутам этого модуля; они не становятся автоматически middleware соседнего модуля или статических ресурсов.

Правила Elysia при этом сохраняются: `onRequest` глобален даже внутри plugin, а явно scoped/global hooks могут выходить за локальную область. Для авторизации API конкретного модуля используйте локальный `onBeforeHandle`. Для поведения всех ресурсов используйте `setup`. Ранний ответ из `onRequest` может завершить lifecycle до `onAfterHandle`; гарантированные заголовки всех HTTP-ответов задавайте через [декларативные headers](../headers-security/).

Root-маршрут, созданный в `setup`, не получает `basePath`. Собственный `prefix` корневого приложения запрещён: для группировки используйте `group`, а для общего mount — `basePath`. Если приложение, возвращённое из `routes`, имеет свой prefix, он вкладывается в `basePath`.

Health checks обрабатываются отдельно и обходят пользовательские middleware, включая авторизацию. Для собственного прикладного состояния используйте путь наподобие `/api/status`; встроенные `/health*` описаны на [отдельной странице](../health/).

## Несколько модулей

Приложение или пресет может объявить `server.modules`:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  server: {
    modules: ["./server/common.ts", "./server/catalog.ts"],
    options: { serviceName: "catalog" },
  },
});
```

Каждый файл экспортирует такой же объект `defineServer`. Поддерживаются относительные и абсолютные файловые пути, `file:` URL и имена экспортируемых модулей пакетов. Относительные пути и имена пакетов разрешаются **от root приложения**, включая запуск с `--config` в другой директории. Сетевой URL модулем не является.

Для собственного собранного пакета пресета привязывайте ссылки к его расположению:

```ts
import { createDefaultPreset, definePreset } from "@micro-chef/cli";

export default definePreset({
  extends: createDefaultPreset(),
  server: {
    modules: [
      import.meta.resolve("./headers.js"),
      import.meta.resolve("./routes.js"),
    ],
  },
});
```

Здесь `.js` обозначает готовые файлы пакета. Такой подход не требует, чтобы транзитивная зависимость пресета была напрямую разрешима из приложения под pnpm. Не копируйте расширения готовых артефактов в относительные импорты исходников самого репозитория.

При наследовании списки конкатенируются: родительский пресет → дочерний пресет → приложение. Пустой список `[]` не очищает унаследованный список; итоговый список может заменить [трансформер](../../reference/transformers/). Локальный `chef.server.ts` всегда добавляется последним, даже если его нет в списке. Дублирование реального файла, в том числе через symlink или явную ссылку на локальный `chef.server.ts`, считается ошибкой.

## Доступ к точке входа и типам

Чтобы закрыть страницу и типы remote в standalone, добавьте `@micro-chef/server-entry-point` в зависимости и подключите в `chef.config.ts` перед сборкой.

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "widgets" },
  server: { modules: ["@micro-chef/server-entry-point"] },
});
```

По умолчанию `bun dist/server/index.js` возвращает 404 для корневых `index.html`, `@mf-types.d.ts` и `@mf-types.zip`, включая обращения к странице через корень приложения и SPA fallback. Чтобы открыть доступ, задайте `CHEF_ENABLE_ENTRY_POINT=true` или `1` и перезапустите сервер. Манифест, чанки, вложенные страницы, dev и preview остаются доступны.

Файлы остаются на диске. При раздаче через CDN или nginx ограничьте доступ и там. Флаг не восстановит HTML, удалённый [плагином Kubernetes](../../plugins/kubernetes-entry-point/).

## Порядок запуска

```text
разрешение ссылок и проверка дублей
  → импорт модулей в порядке списка
  → проверка default exports
  → все setup на общем корне
  → все routes в отдельных приложениях под basePath
  → request logging и политики ответов
  → встроенные HTTP/WS-обработчики и health
  → listen
  → готовность
```

Все `setup` заканчиваются до первого `routes`. Все модули получают один неизменяемый снимок options. Если `setup` возвращает новый экземпляр Elysia, он заменяет текущий корень: настройки предыдущего экземпляра не переносятся автоматически. Для сохранения общей композиции расширяйте переданный сервер.

При замене корня после других `setup` Chef выводит предупреждение с номерами модулей. Нумерация начинается с единицы и учитывает порядок после объединения пресетов и проекта. Если замена сбросит уже установленный через Chef прокси запросов или resolver адресов backend, запуск прервётся с ошибкой. В частности, после подключения feature-прокси используйте переданный экземпляр Elysia.

Вызывайте `installRequestProxy` и `installBackendTargetResolver` в `setup`. Внутри `routes` Chef отклоняет такую регистрацию, поскольку корневой сервер не получит обработчик.

Явные пользовательские маршруты имеют приоритет над автоматическими proxy и frontend fallback. Поэтому обработчик, сам вернувший 404, остаётся 404 и не превращается в HTML SPA. Пользовательский catch-all также способен перекрыть встроенную раздачу ресурсов; регистрируйте его с пониманием этой области действия.

## Что попадает в сборку

Dev импортирует исходные модули при запуске. Изменения `chef.server.ts` и подключённых серверных модулей требуют перезапуска dev-команды; клиентский HMR не заменяет серверный lifecycle.

Build разрешает модули и собирает их зависимости обычным `Bun.build`, но не выполняет top-level код модулей и их hooks. Preview и standalone выполняют код из сборки. Help и сторонние команды не импортируют эти модули. Текущий `chef.config.ts` при preview всё ещё проходит обычную загрузку CLI, однако текущий `chef.server.ts` не заменяет собранную версию.

Не импортируйте `chef.config.ts`, Rsbuild или Rspack из серверного модуля. Production build отклоняет такие зависимости, включая косвенный импорт основного конфига. Используйте runtime entry `@micro-chef/cli/server` и передавайте нужные build-time данные через `server.options`.

Options — JSON-объект. Функции, `undefined`, `BigInt`, `Date`, `NaN`, бесконечности, `-0`, Symbol, циклы и ключ `__proto__` не подходят. Вложенные данные замораживаются; изменение options в обработчике не поддерживается. Секреты запуска читайте из `process.env` внутри серверного кода: options сохраняются в артефакте.

Старый `chef.server.config.ts` вызывает ошибку даже при наличии нового файла. Переименуйте его в `chef.server.ts`, замените helper на `defineServer`, разделите прежний `configure` на общую подготовку `setup` и маршруты `routes`.

## Другой серверный провайдер

Сервер выбирается составом Chef-плагинов. Стандартный пресет включает Elysia; другой `ServerProvider` регистрируется через `serverProviderPoint` из `@micro-chef/server`. Перед build/dev/preview должен быть ровно один провайдер: отсутствие и несколько регистраций — ошибки.

Провайдер реализует `build`, `startDev` и `preview`, возвращает handle с `close` и при необходимости `onError`. Он может резервировать собственные пути сборки через `reservedOutputPaths`; Elysia резервирует `server`. Core не импортирует Elysia, а `chef.server.ts` остаётся контрактом именно Elysia-провайдера. Подробнее об этой границе — в [архитектуре](../../concepts/architecture/) и [extension points](../../plugins/extensions/).
