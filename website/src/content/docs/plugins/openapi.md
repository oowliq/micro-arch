---
title: OpenAPI и Kubb
description: Генерация типов, Fetch-клиентов, React Query, Faker и MSW из схем объявленных backend.
sidebar:
  order: 5
---

`@micro-chef/plugin-openapi` генерирует TypeScript-код по OpenAPI-схемам backend из итогового `ChefConfig`. Плагин добавляет команду `chef openapi` и автоматическую генерацию перед dev/build. В стандартный пресет он не включён: подключение всегда явное.

## Подключение

Пример предполагает, что пакет плагина уже доступен в workspace или установлен из подготовленного артефакта. Пакеты Micro Chef пока не опубликованы; способ локального подключения описан в [установке](../../getting-started/installation/).

```ts
import { defineConfig } from "@micro-chef/cli";
import { createOpenApiPlugin } from "@micro-chef/plugin-openapi";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  backends: [
    {
      from: "/api/catalog",
      to: "https://catalog.example.com",
      attributes: { schema: "https://catalog.example.com/openapi.json" },
    },
    {
      from: "/api/files",
      to: "https://files.example.com",
    },
  ],
  plugins: [
    createOpenApiPlugin({
      schema: (backend) => backend.attributes?.schema,
      outputDir: "src/generated/api",
    }),
  ],
});
```

```sh
pnpm exec chef openapi
pnpm exec chef openapi --mode development
pnpm exec chef dev
pnpm exec chef build
```

В примере генерируется только catalog: callback возвращает `undefined` для files. Строковый `outputDir` — родитель, поэтому результат catalog попадёт в `src/generated/api/backend-api-catalog`. Отсутствие схемы одного backend не препятствует обработке остальных.

## Полный контракт настроек

```ts
interface OpenApiOptions {
  schema: (
    backend: BackendProxy,
  ) => string | undefined | Promise<string | undefined>;
  outputDir: string | ((backend: BackendProxy) => string);
}
```

Оба поля обязательны. Factory проверяет, что `schema` — функция, а `outputDir` — функция либо непустая строка. Callback `outputDir` синхронный; callback `schema` может быть async. Отдельных options команды `openapi` нет: output и выбор схем задаются при создании плагина. Глобальные `--root`, `--config`, `--mode`, `--target` работают по обычным правилам CLI.

Плагин имеет id `chef:openapi`. Несколько вызовов factory в одном проекте дадут конфликт id; для нескольких backend используйте один callback, различающий их по `from` или `attributes`.

## Момент генерации

Setup регистрирует команду, этап `openapi` и hook. Он не разрешает схемы и не загружает Kubb. Для dev/build `beforeCommand` получает финальные backend после пресетов, transformers и resolve. Генерация заканчивается до создания сборщика, поэтому сгенерированные импорты доступны первой компиляции.

`chef openapi` и `chef types` выполняют ту же генерацию. Чтобы пропустить её, используйте `chef types --exclude openapi`. Hook не запускает её повторно для команды openapi. Preview, help и сторонние команды автоматическую генерацию не вызывают. Пересборки HMR также не являются новым запуском command hook: схема генерируется один раз при старте `chef dev`, а не при каждом изменении исходника.

Если все callbacks вернули `undefined`, плагин сообщает «нет бэкендов для генерации» и не загружает Kubb. В этом пути ему даже не требуется чтение `package.json` для определения дополнительных генераторов.

## URL схемы и окружение

`schema` должен вернуть абсолютный HTTP(S) URL без username/password и fragment. Относительный `/openapi.json`, `file:` URL и адрес вида `https://user:password@host/schema` отклоняются. Query-параметры технически допустимы, но не печатайте содержащие секреты адреса в собственных callback-ошибках и логах.

Плагин не выводит адрес схемы автоматически из `backend.to`. Это позволяет разделить runtime upstream и место хранения спецификации. `attributes` — строковые метаданные; никакой встроенной подстановки переменных в `attributes.schema` нет. Если адрес зависит от окружения, постройте его в конфигурации или callback:

```ts
import { createOpenApiPlugin } from "@micro-chef/plugin-openapi";

export const openApi = createOpenApiPlugin({
  schema(backend) {
    if (backend.from !== "/api/catalog") {
      return undefined;
    }

    return process.env.CATALOG_SCHEMA_URL;
  },
  outputDir: () => "src/generated/catalog-api",
});
```

Локальные `.env` и `chef.env.ts` загружаются до `chef.config.ts`, поэтому значение уже доступно. Команда openapi по умолчанию использует mode `production`; для development-файлов передайте `--mode development`. В публичном API плагина нет опции headers или auth для загрузки схемы. Backend `headers` описывают ответы прокси и не становятся заголовками запроса схемы.

Kubb получает сетевое разрешение на host выбранной схемы; чтение локальных файлов выключено. Внешние references на другой host не входят в разрешённую область. Генерация каждого backend получает общий сигнал отмены и timeout 30 секунд. Callback выбора схемы выполняется до этого Kubb timeout; его собственные долгие операции следует ограничивать в пользовательском коде.

## Что генерируется

Типы TypeScript и Fetch-клиент включаются всегда. Дополнительные генераторы выбираются по прямым объявлениям зависимостей в `package.json` приложения:

| Наличие пакета                   | Дополнительный результат           |
| -------------------------------- | ---------------------------------- |
| `@faker-js/faker`                | Faker factories                    |
| `@tanstack/react-query`          | React Query hooks с Fetch-клиентом |
| `msw`                            | MSW handlers                       |
| `msw` вместе с `@faker-js/faker` | MSW использует Faker parser        |
| `msw` без Faker                  | MSW использует data parser         |

Учитываются `dependencies`, `devDependencies`, `optionalDependencies` и `peerDependencies`. Транзитивное присутствие в node_modules не включает генератор. Плагин не устанавливает runtime-зависимости автоматически: проект должен иметь нужные пакеты для своего сгенерированного кода.

Текущая интеграция использует Kubb `5.29.3`, адаптер OAS `5.29.3`, TypeScript plugin `6.0.5`, Fetch `6.7.5`, React Query `5.14.4`, Faker `5.6.7`, MSW `6.3.9`. Это версии пакетов реализации, а не набор пользовательских настроек. Отдельный `kubb.config.ts` Micro Chef здесь не читает; публичный контракт ограничен `schema` и `outputDir`.

OAS integer отображается в TypeScript number. Встроенное форматирование, lint и Kubb lockfile отключены. Плагин управляет публикацией файлов самостоятельно; Kubb пишет в промежуточный каталог без очистки пользовательского output.

## Адреса запросов клиента

Базовый URL клиента — публичный `backend.from`, а не внутренний `backend.to`. Для `from: '/api/catalog'` операция `/products/{id}` обращается к `/api/catalog/products/{id}`. Для `from: '/'` baseURL становится пустой строкой.

Servers из документа и отдельных операций удаляются из адаптированного представления схемы. Внутренний upstream таким образом не должен переопределять публичный прокси или попадать в client runtime через OpenAPI `servers`.

При развёртывании под внешними префиксами генератор сам не применяет `CHEF_DEPLOYMENT_PREFIX`, `CHEF_APP_PREFIX`, `basePath` или `appUrl`. Если API доступен только через полный адрес приложения, настройте runtime baseURL клиента на уровне приложения с помощью [адресации](../../deployment/prefixes/). `backend.from` остаётся контрактом локального маршрута.

В интеграционном примере со схемой операции `getProduct` получившаяся структура содержит `.kubb/client.ts` и `clients/getProduct.ts`:

```ts
import { client } from "./generated/api/backend-api/.kubb/client";
import { getProduct } from "./generated/api/backend-api/clients/getProduct";

const url = client.getUrl({
  url: "/products/{id}",
  path: { id: "red apple" },
});

const response = await getProduct({ path: { id: "red apple" } });
const product = response.data;
```

Здесь ожидается backend `/api`; URL получается `/api/products/red%20apple`. Имена функций и файлов зависят от вашей схемы, поэтому сверяйте импорты с результатом генерации, а не переносите имя `getProduct` в произвольный API.

## Правила output

При строковом `outputDir` подпапка называется `backend` плюс `from` с заменой `/` на `-`: `/api` даёт `backend-api`, `/` — `backend-`. Callback возвращает точный конечный каталог без добавления подпапки.

```ts
createOpenApiPlugin({
  schema: (backend) => backend.attributes?.schema,
  outputDir(backend) {
    return backend.from === "/api/catalog"
      ? "src/generated/catalog"
      : "src/generated/other";
  },
});
```

Такой callback подходит только если все выбранные backend получают разные пути. Совпадающие или вложенные каталоги запрещены. Сравнение учитывает и совпадения только по регистру. Например, `/api/users` и `/api-users` дают одинаковую стандартную подпапку; выберите явные разные пути.

Output обязан быть отдельным каталогом внутри реального корня проекта, не самим root, не `.git` и не `node_modules`. Нельзя проходить через файл или символическую ссылку в цепочке каталогов. Абсолютный путь допустим, если выполняет эти условия. Проверяются все цели до начала самой генерации.

Непустой каталог принимается только при точном служебном маркере `.chef-openapi.json`. Новый каталог может отсутствовать или быть пустым. Маркер означает, что весь каталог принадлежит генератору: не храните там ручные файлы, они будут заменены вместе с прежним результатом.

## Повторная генерация и ошибки

Сначала код создаётся во временной соседней папке. После успеха записывается маркер, прежний output временно перемещается, новый занимает его место. Если публикация не удалась, предыдущий каталог восстанавливается. Устаревшие generated-файлы исчезают при замене: например, удаление `msw` из package.json убирает ранее созданные mocks.

Эта гарантия относится к одному backend. Backend обрабатываются последовательно; если второй упал, успешно обновлённый первый не откатывается. Нельзя считать весь запуск единой транзакцией. Ошибки схемы или генерации имеют общий безопасный текст без содержимого ответа; прежний результат текущего backend сохраняется.

При проблеме проверьте доступность и корректность схемы, разрешённый host references, прямые зависимости приложения, права и принадлежность output. Для конфликтов каталогов используйте callback с точными путями. Подробности общего процесса запуска — в [жизненном цикле](../../concepts/lifecycle/).
