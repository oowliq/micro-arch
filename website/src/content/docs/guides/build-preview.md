---
title: Сборка, анализ и preview
description: Production-артефакты, Rsdoctor, proxy-remotes и границы preview.
sidebar:
  order: 3
---

## Обычный цикл

```sh
pnpm exec chef build
pnpm exec chef preview
```

Build компилирует браузерные исходники и серверный модуль. Общий SUCCESS
появляется после завершения обеих частей. Preview запускает готовый сервер
из каталога сборки; компилятор Rsbuild для этого не создаётся.

Изменение `chef.server.ts`, backend URL или клиентского исходника после build
не меняет уже созданный сервер. Нужна повторная сборка. Существующий
`chef.config.ts` всё равно участвует в bootstrap команды preview; для запуска
без исходного проекта используйте `bun dist/server/index.js`.

## Выходной каталог

```sh
pnpm exec chef build --out-dir release
pnpm exec chef preview --out-dir release
```

Default — `dist`. Каталог обязан находиться внутри root проекта, не совпадать
с ним и не содержать source entry. Учтены symlink и служебные каталоги.
Нельзя направить output в `.git`, `.hg`, `.svn`, `node_modules` или использовать
server provider reserved paths для клиентских assets.

Задавайте корневой output через Chef `output.dir` или `--out-dir`. Изменение
корня через native Rsbuild hooks будет отклонено. Настройка вложенных путей
JS/CSS допустима, если они не пересекаются с резервами provider.
Elysia резервирует каталог `server`.

## Файл robots.txt

Чтобы попросить поисковых роботов не обходить сайт, подключите
`@micro-chef/plugin-robots-txt` в `chef.config.ts`.

```ts
import { defineConfig } from "@micro-chef/cli";
import { createRobotsTxtPlugin } from "@micro-chef/plugin-robots-txt";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  plugins: [createRobotsTxtPlugin()],
});
```

При каждом `chef build` плагин создаёт `robots.txt` в корне выходного
каталога (по умолчанию `dist`) с двумя строками в UTF-8.

```text
User-agent: *
Disallow: /
```

Если есть `public/robots.txt`, плагин заменяет только копию в сборке.
`chef dev` продолжает раздавать исходный файл. Preview и standalone
раздают готовый файл под `basePath`. Если приложение смонтировано по
`/catalog`, для роботов настройте выдачу файла с корня сайта по
`/robots.txt`. Правила в корне действуют на весь сайт.

## Манифест assets

Встроенный `RspackManifestPlugin` создаёт `manifest.json` в каталоге сборки:
он сопоставляет имена assets с выходными файлами, включая хеши JS/CSS.
Плагин подключён со стандартными настройками и работает также при
`federation: false`. В dev манифест доступен по `<basePath>/manifest.json`.

`mf-manifest.json` создаётся отдельно плагином Module Federation и описывает
контейнер и exposes. `manifest.json` его не заменяет. Preview раздаёт
манифест assets из готовой сборки.

## Метаданные микрофронтенда

Откройте `<basePath>/__chef/meta.json`, чтобы узнать, какая сборка обслуживает
запрос. В корне сайта это `/__chef/meta.json`, а при `basePath: "/demo/catalog"`
используйте `/demo/catalog/__chef/meta.json`. Файл доступен и при `federation: false`.

```json
{
  "name": "@demo/catalog",
  "version": "1.2.0",
  "commitHash": "8b2b948e1c0c3f4ea44722c8a9e77d1ad97c75fb",
  "gitTag": "v1.1.0",
  "mode": "staging",
  "target": "kubernetes"
}
```

- `name` складывается из `app.scope` и `app.name`. Chef берёт `version` из
  `package.json` в корне приложения. Без файла или непустой строки версии
  значение равно `null`.
- `commitHash` содержит полный хеш `HEAD`. В `gitTag` попадает ближайший
  доступный тег в истории этого коммита, включая лёгкие теги. Тег может
  относиться к более раннему коммиту. Если в локальной истории нет тега,
  `gitTag` равен `null`. Без Git или коммита оба поля равны `null`.
- `mode` и `target` отражают параметры команды, создавшей файл.

`chef build` записывает снимок в `__chef/meta.json` внутри выходного каталога.
Если в проекте есть `public/__chef/meta.json`, сборка остановится до очистки каталога.
Preview и standalone раздают снимок из сборки. В `chef dev` снимок создаётся
при запуске. Чтобы обновить его после смены коммита, перезапустите dev.

## Mode и target

```sh
pnpm exec chef build --mode staging --target kubernetes
```

Mode выбирает окружение, target сообщает конфигурации назначение сборки.
`kubernetes` не генерирует манифесты и не выполняет деплой. Например,
трансформер может по target выбрать сервисные backend-адреса. Эти адреса
будут сохранены в серверной сборке. Подробнее — [трансформеры](../../reference/transformers/).

## Rsdoctor

```sh
pnpm exec chef build --rsdoctor
```

Опция включает анализ сборки и создаёт отчёт в `.rsdoctor` внутри корня
проекта. Отчёт предназначен для локального анализа модулей и зависимостей;
production-сервер не раздаёт `.rsdoctor` как публичные assets.
Обычная сборка без флага не подключает аналитический плагин.

## Прокси remote в готовой сборке

```sh
pnpm exec chef build --proxy-remotes
pnpm exec chef preview
```

Dev включает проксирование объявленных remote автоматически. Production
сохраняет прямые entries, если флаг не указан. `--proxy-remotes` записывает
прокси-маршруты в серверный артефакт; это решение времени сборки.
Не добавляйте флаг к preview — его командные options такого параметра не имеют.

Адреса remote должны разрешаться при сборке: абсолютный entry или подходящий
`devOrigin`. Передачей credentials и серверным прокси управляют отдельные
поля remote; [подробный контракт](../../federation/proxy/).

## Что проверять перед размещением

1. Выполните build в нужном mode и target.
2. Запустите preview и откройте начальную страницу и вложенный SPA URL.
3. Проверьте lazy-import remote, API и статический файл из `public/`.
4. Проверьте runtime env при запуске самостоятельного сервера.
5. Переносите весь каталог сборки, сохраняя относительные пути.

Preview не является доказательством работы внешнего TLS, ingress, DNS или
отдельного registry. Их проверяют в целевом окружении. Для deployment см.
[общую схему](../../deployment/overview/) и [контейнеры](../../deployment/containers/).
