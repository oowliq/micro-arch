---
title: Первое приложение
description: Минимальный работающий проект, dev, production build и preview.
sidebar:
  order: 3
---

В этом руководстве мы сначала запустим обычное браузерное приложение. После
этого его можно превратить в host или remote, не меняя базовый workflow.
Нужны зависимости из [инструкции установки](../installation/).

## 1. Подготовьте файлы

```text
examples/tutorial/
  package.json
  chef.config.ts
  src/
    index.ts
```

`package.json` приведён в инструкции установки. В `chef.config.ts`:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "tutorial" },
  federation: false,
  dev: { host: "127.0.0.1", port: 3100 },
  server: { host: "127.0.0.1", port: 4100 },
});
```

`scope` и `name` идентифицируют приложение. Они не добавляют URL-префикс.
`federation: false` отключает Federation для первого примера.
Entry по умолчанию — `./src/index.ts`.

В `src/index.ts`:

```ts
const heading = document.createElement("h1");
heading.textContent = "Привет, Micro Chef!";

const description = document.createElement("p");
description.textContent = "Приложение запущено через chef dev.";

document.body.append(heading, description);
```

Собственный HTML-файл для этого примера не нужен: стандартный backend создаёт
страницу и подключает entry.

## 2. Запустите разработку

Из корня репозитория:

```sh
pnpm --filter @micro-chef-example/tutorial dev
```

Откройте `http://127.0.0.1:3100/`. Измените текст в исходнике: dev-сборщик
обновит приложение. Если меняете `chef.config.ts` или окружение, перезапустите
Chef — автоматическое перечитывание этих файлов не обещается.

Занятый порт 3100 вызовет ошибку. Chef не перейдёт незаметно на 3101: это
сохраняет ожидаемые адреса host/remote и callback URL.

## 3. Соберите результат

Остановите dev через Ctrl+C и выполните:

```sh
pnpm --filter @micro-chef-example/tutorial build
pnpm --filter @micro-chef-example/tutorial preview
```

Откройте `http://127.0.0.1:4100/`. Теперь сервер использует `server.port`,
а не `dev.port`, и раздаёт файлы готовой сборки. Клиентские файлы и сервер
находятся в `examples/tutorial/dist`.

Самостоятельный сервер запускается из каталога приложения:

```sh
bun dist/server/index.js
```

Не запускайте его одновременно с preview на том же порту. Содержимое `dist`
нужно переносить целиком: одного `index.html` недостаточно для серверных
возможностей. Подробнее — [сборка и preview](../../guides/build-preview/).

## 4. Добавьте статический файл

Положите `logo.svg` в `public/`. В браузере он доступен как `/logo.svg`.
При `basePath: "/tutorial"` адрес станет `/tutorial/logo.svg`.
Имя файла не превращается автоматически в имя с content hash.

Для прикладных URL удобно использовать отдельный пакет `@micro-chef/runtime`:

```ts
import { appUrl } from "@micro-chef/runtime";

const image = document.createElement("img");
image.src = appUrl("/logo.svg");
image.alt = "Логотип приложения";
document.body.append(image);
```

Перед этим добавьте `"@micro-chef/runtime": "workspace:*"` в dependencies
проекта и выполните `pnpm install`. `appUrl` учитывает адрес текущей
компиляции; детали — в [документации размещения](../../deployment/prefixes/).

## 5. Выберите следующий сценарий

- [React и стили](../../guides/react-styles/) — JSX, Sass, CSS Modules.
- [Host и remote](../../federation/host-remote/) — импорт компонента из другого приложения.
- [Backend-прокси](../../server/backends/) — запросы `/api` без отдельного браузерного origin.
- [Серверный модуль](../../server/modules/) — собственные маршруты и middleware.
- [Полный конфиг](../../reference/configuration/) — значения по умолчанию и ограничения.
