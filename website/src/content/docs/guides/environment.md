---
title: Окружение и публичные настройки
description: Порядок .env, chef.env.ts, PUBLIC_ и настройки запуска без пересборки.
sidebar:
  order: 4
---

У Micro Chef есть три разных момента передачи данных: загрузка окружения
CLI, подстановка в браузерный bundle при build и подготовка runtime-настроек
при старте сервера. Выбирайте механизм по тому, когда значение должно меняться.

## Приоритет локальных файлов

Chef читает файлы от низкого приоритета к высокому:

```text
.env
  → .env.local
    → .env.<mode>
      → .env.<mode>.local
        → уже существующие переменные процесса
          → результат chef.env.ts
```

Отсутствующий файл пропускается. Существующее значение процесса, включая
пустую строку, выигрывает у файлов. Подстановки dotenv-expand применяются
к загруженным значениям; унаследованные значения процесса не разворачиваются
повторно. Mode `local` зарезервирован, потому что `.env.local` — отдельный слой.

Команды `dev` и `storybook` по умолчанию используют `development`, остальные проектные команды —
`production`. `--mode staging` меняет имя режима. `NODE_ENV` и mode — разные
значения: `--mode production` сам по себе не переключает формат логов.

## Ранняя загрузка из внешнего источника

`chef.env.ts` выполняется до импорта `chef.config.ts` и его зависимостей:

```ts
import type { EnvLoader } from "@micro-chef/cli";

const loadEnvironment: EnvLoader = async ({ mode, signal }) => {
  const url = new URL("https://config.example.com/public-settings");
  url.searchParams.set("mode", mode);
  const response = await fetch(url, { signal });

  if (!response.ok) {
    throw new Error("Источник настроек недоступен");
  }

  const settings = await response.text();
  return { PUBLIC_SETTINGS_TEXT: settings };
};

export default loadEnvironment;
```

Контекст содержит `root`, `command`, `mode`, `target`, `signal`. Результат —
`Record<string, string>`: числа, boolean, null и вложенные объекты не подходят.
Имена непустые, без `=` и NUL; значения без NUL. Возвращённые значения
перекрывают и файлы, и окружение процесса.

При ошибке Chef скрывает исходный текст исключения загрузчика, включая debug:
ошибка fetch может содержать URL с credentials или тело ответа.
Не печатайте секреты сами. Глобальный help, version и create не запускают
этот загрузчик; проектный help запускает.

## PUBLIC_ фиксируется при сборке

В `.env.production`:

```dotenv
PUBLIC_RELEASE_LABEL=production
```

В браузерном исходнике:

```ts
const label = process.env.PUBLIC_RELEASE_LABEL;
document.title = `Каталог — ${label}`;
```

Значение попадёт в bundle. Перезапуск готового сервера с другим значением
не заменит уже встроенную строку. Не используйте `PUBLIC_` для токенов,
паролей или приватных URL с credentials. Даже минифицированный JS доступен читателю.

В конфигурации сборки можно читать другие `process.env.*`; автоматическая
публикация браузеру ограничена `PUBLIC_`. Самостоятельное добавление define
через `rsbuild.configure` остаётся ответственностью приложения.

## Типы переменных окружения

Добавьте `@micro-chef/plugin-env-types` в зависимости проекта и подключите
плагин в `chef.config.ts` или общем пресете.

```ts
import { defineConfig } from "@micro-chef/cli";
import { createEnvTypesPlugin } from "@micro-chef/plugin-env-types";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  plugins: [createEnvTypesPlugin()],
});
```

Перечислите ключи в `.env.example` в корне приложения. Значения можно оставить пустыми.

```dotenv
PUBLIC_TITLE=
SERVER_TOKEN=
```

При запуске `chef dev`, `chef build` или `chef types` с файлом `.env.example` плагин создаёт `src/variables.d.ts`.
В этом примере `NodeJS.ProcessEnv` получает оба ключа, а `ImportMetaEnv`
только `PUBLIC_TITLE`. При чтении тип значения — `string | undefined`,
ведь пример не гарантирует наличия переменной. Плагин не копирует значения
и не меняет правила публикации в браузер.

В начало `src/env.d.ts` плагин добавляет недостающие ссылки на
[типы изображений](#импорт-изображений) и файл с переменными.

```ts
/// <reference types="@micro-chef/cli/client" />
/// <reference path="./variables.d.ts" />
```

Если файла нет, он создаётся. Здесь можно хранить свои декларации.
Включите `src/env.d.ts` в область
проверки TypeScript, если ваш `tsconfig.json` перечисляет файлы явно.

Файл `src/variables.d.ts` обновляется целиком. Если это имя уже занято
ручными объявлениями, плагин остановит команду и сохранит файл.
Перенесите свои объявления в `src/env.d.ts` и освободите имя.
Для генерации используйте обычные файлы и каталог `src` без символических ссылок.

После правки `.env.example` перезапустите dev или выполните build.
Пустой пример очищает список ключей. Без `.env.example` плагин добавляет
только ссылку на `@micro-chef/cli/client`. Если `src/variables.d.ts`
и ссылка на него уже есть, плагин оставляет их без изменений.

## Импорт изображений

Для обычных импортов PNG, SVG, JPEG, WebP и других изображений достаточно
одной строки в начале `src/env.d.ts`. Она работает и без плагина,
и без `.env.example`. Отдельный пакет для типов изображений не требуется.

```ts
/// <reference types="@micro-chef/cli/client" />
```

Теперь TypeScript знает, что результат импорта — строка с адресом ресурса.

```ts
import logo from "./logo.png";
import icon from "./icon.svg";

const images: string[] = [logo, icon];
```

Если в `src/env.d.ts` уже есть ручные объявления изображений или ссылка
на `@rsbuild/core/types` либо `vite/client`, плагин пропускает добавление
клиентских типов Chef, чтобы избежать конфликтов. Для перехода удалите
дублирующиеся объявления и оставьте одну ссылку на `@micro-chef/cli/client`.
Проверьте также другие файлы деклараций и `compilerOptions.types` —
плагин проверяет только `src/env.d.ts`.

## Runtime-конфигурация

Если один артефакт должен работать на нескольких стендах, объявите
`runtimeConfig` в конфиге и читайте его через `@micro-chef/runtime`.
Сервер преобразует env при старте и встраивает публичные значения в JS;
это работает и для remote, HTML которого пользователь не открывал.

Схема, типы, обязательные значения и полные примеры находятся на странице
[runtime-конфигурации](../../deployment/runtime-config/).
Отдельный HTTP-запрос JSON перед `getRuntimeConfig()` не требуется.

## Окружение и Turborepo

При запуске через Turbo он контролирует доступные task env. В текущем
репозитории `PUBLIC_*` передаётся в app dev/build, а служебные Chef-переменные
перечислены отдельно. Если конфигурация читает вашу новую shell-переменную,
разрешите её в task env вашего workspace; иначе прямой `chef` и запуск через
Turbo могут получать разные значения. Файлы `.env` Chef загружает сам.

При завершении CLI возвращает принадлежащие ему env-изменения к исходным
значениям, если сторонний код не поменял их после применения.
Полный перечень — [переменные окружения](../../reference/environment-variables/).
