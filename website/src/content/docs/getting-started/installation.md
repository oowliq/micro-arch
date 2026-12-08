---
title: Установка и окружение
description: Bun, pnpm, Node.js, workspace и установка до публикации пакетов.
sidebar:
  order: 2
---

## Необходимые инструменты

| Инструмент | Для чего нужен                              | Версия репозитория                                                  |
| ---------- | ------------------------------------------- | ------------------------------------------------------------------- |
| Bun        | Выполнение Chef, серверов и тестов          | 1.4.5                                                               |
| pnpm       | Установка зависимостей и workspace          | 12.25.1                                                             |
| Node.js    | Инструменты сборки, pnpm, сайт документации | Для всего репозитория удобно использовать актуальный Node 24 или 26 |
| TypeScript | Проверка типов и генерация declarations     | 7.0.2                                                               |

Сам Chef выполняется под Bun. Установленного Node.js без Bun недостаточно.
Для инструментов CLI требуется Node 22 ≥22.18, 24 ≥24.11 или ≥26;
сайт документации на Astro имеет отдельный минимум Node ≥22.23.4.

Проверьте доступность исполняемых файлов:

```sh
bun --version
pnpm --version
node --version
```

## Запуск из репозитория

Пакеты ещё не опубликованы. В существующем checkout выполните:

```sh
pnpm install --frozen-lockfile
pnpm build:packages
pnpm --filter @micro-chef-example/remote dev
```

Во втором терминале, в том же корне:

```sh
pnpm --filter @micro-chef-example/host dev
```

Откройте `http://127.0.0.1:3000/`. Host импортирует React-компонент remote с
порта 3001. Для одновременного запуска примеров можно использовать `pnpm dev`.

Сначала запускайте remote: автоматическая загрузка его типов требует
доступного manifest и архивов declarations. Браузер и получение типов — разные
каналы, поэтому успешный HTTP-ответ страницы ещё не подтверждает доступность типов.

## Собственный проект внутри workspace

Каталоги `examples/*` уже включены в workspace. Создайте, например,
`examples/tutorial` с таким `package.json`:

```json
{
  "name": "@micro-chef-example/tutorial",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "chef dev",
    "build": "chef build",
    "preview": "chef preview"
  },
  "dependencies": {
    "@micro-chef/cli": "workspace:*"
  }
}
```

Добавьте конфигурацию и исходник из [быстрого старта](../quickstart/), затем
выполните из корня:

```sh
pnpm install
pnpm build:packages
pnpm --filter @micro-chef-example/tutorial dev
```

`workspace:*` работает только внутри этого pnpm workspace. Не переносите такую
зависимость в самостоятельный проект без доступного локального пакета.

## Самостоятельный проект и tarballs

Для проверки распространяемых пакетов в репозитории есть:

```sh
pnpm verify:package
```

Эта команда собирает tarballs и проверяет установку чистого потребителя вне
workspace; это проверка распространения, а не публикация в npm.
Если вы готовите собственную поставку, упакуйте все пакеты после сборки:

```sh
pnpm --filter "./packages/*" pack --pack-destination .artifacts/packages
```

Команда выполняется из корня репозитория и сохраняет архивы в его
`.artifacts/packages`. Установите нужные tarballs вместе с их локальными
`@micro-chef/*` зависимостями; одна упаковка CLI не делает неопубликованные
зависимости доступными из registry. Для регулярной командной разработки удобнее
приватный registry с согласованным набором опубликованных версий.

Для воспроизводимой локальной установки скопируйте восемь архивов в
`vendor/` нового проекта и добавьте рядом с его `package.json`
`pnpm-workspace.yaml`:

```yaml
overrides:
  "@micro-chef/core": file:vendor/micro-chef-core-0.1.0.tgz
  "@micro-chef/runtime": file:vendor/micro-chef-runtime-0.1.0.tgz
  "@micro-chef/server": file:vendor/micro-chef-server-0.1.0.tgz
  "@micro-chef/plugin-elysia": file:vendor/micro-chef-plugin-elysia-0.1.0.tgz
  "@micro-chef/plugin-rsbuild": file:vendor/micro-chef-plugin-rsbuild-0.1.0.tgz
  "@micro-chef/plugin-module-federation": file:vendor/micro-chef-plugin-module-federation-0.1.0.tgz
  "@micro-chef/plugin-openapi": file:vendor/micro-chef-plugin-openapi-0.1.0.tgz
  "@micro-chef/cli": file:vendor/micro-chef-cli-0.1.0.tgz
```

Версии в именах должны совпадать с фактически созданными архивами. Затем
объявите необходимые прямые зависимости и выполните `pnpm install`:

```json
{
  "name": "micro-chef-tutorial",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "chef dev",
    "build": "chef build",
    "preview": "chef preview"
  },
  "dependencies": {
    "@micro-chef/cli": "file:vendor/micro-chef-cli-0.1.0.tgz",
    "@micro-chef/runtime": "file:vendor/micro-chef-runtime-0.1.0.tgz"
  }
}
```

Overrides перенаправляют также транзитивные зависимости CLI на локальные
архивы. Без них менеджер может попытаться загрузить неопубликованные
`@micro-chef/*` из registry. Внешние зависимости по-прежнему требуют доступного
registry или подготовленного кеша. Такой же принцип проверяется package smoke.

## Windows

Команды pnpm одинаковы в PowerShell и cmd. pnpm создаёт launcher `chef.cmd` и
`chef.ps1`; Unix shell не является обязательным условием запуска.
Пути с пробелами заключайте в кавычки:

```powershell
pnpm exec chef dev --root "C:\Projects\Demo App" --port 3100
```

Для завершения используйте Ctrl+C. Принудительное завершение в диспетчере задач
не гарантирует cleanup. Windows x64 входит в CI-матрицу, но локальный прогон
macOS не подтверждает работу конкретного изменения на Windows.

## Частые проблемы установки

- `bun` не найден: проверьте PATH в том же терминале, из которого запускается pnpm.
- Не найден `dist/bin`: сначала выполните `pnpm build:packages`.
- Registry отвечает 404 на `.tgz`: проверьте сам tarball и registry; это не ошибка HMR.
- Установка требует более свежий Node: учитывайте требования сайта Astro отдельно.
- Не подменяйте lockfile: в репозитории используется только `pnpm-lock.yaml`.

Далее: [первое приложение](../quickstart/) или [создание из шаблона](../../guides/create/).
