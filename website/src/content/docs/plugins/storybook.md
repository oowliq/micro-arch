---
title: Storybook
description: Разработка React-компонентов с Rsbuild, Elysia, прокси и Module Federation.
---

Плагин `@micro-chef/plugin-storybook` добавляет команды `chef storybook` и
`chef storybook-build` только в выбранные приложения. Для обычного `chef dev`
запускать Storybook не нужно.

## Подключение

Добавьте `@micro-chef/plugin-storybook` той же версии, что и CLI, в
`devDependencies` приложения. Установите зависимости Storybook в этом же
проекте. Chef запускает обе команды Storybook тем же исполняемым файлом
Bun, которым запущен CLI. Проверены Bun 1.4.5 и самостоятельная сборка
pnpm 12.25.1 без `node` в `PATH`. Запускайте команды через `pnpm exec`,
чтобы Storybook мог определить менеджер пакетов. Сторонние дополнения
и скрипты проекта могут отдельно требовать Node.js.

```sh
pnpm add -D -E storybook@11.0.5 storybook-react-rsbuild@4.0.1 @rsbuild/core@2.3.6
```

В `chef.config.ts` подключите плагин. Если компоненты используют другие
микрофронты, включите `federation: true` в параметрах плагина. Список
зависимостей и адреса берутся из обычной конфигурации приложения.

```ts
import { defineConfig } from "@micro-chef/cli";
import { createStorybookPlugin } from "@micro-chef/plugin-storybook";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  plugins: [createStorybookPlugin({ federation: true })],
  backends: [{ from: "/api", to: "http://localhost:8080" }],
  federation: {
    remotes: [
      {
        name: "@demo/widgets",
        entry: "http://localhost:3001/mf-manifest.json",
      },
    ],
    shared: {
      react: { singleton: true },
      "react-dom": { singleton: true },
    },
  },
});
```

Для локальных компонентов достаточно `createStorybookPlugin()`. По умолчанию
плагин игнорирует Federation приложения. Сочетание опции `federation: true`
с корневым `federation: false` приводит к ошибке.

Если в `.storybook/main.ts` уже указан `storybook-react-rsbuild`, менять файл
не нужно. Команды `chef storybook` и `chef storybook-build` автоматически
добавляют пресет Chef после конфигурации проекта. Для нового проекта
достаточно обычного конфига Storybook.

```ts
import type { StorybookConfig } from "storybook-react-rsbuild";

export default {
  framework: "storybook-react-rsbuild",
  stories: ["../src/**/*.stories.tsx"],
  typescript: { reactDocgen: false },
} satisfies StorybookConfig;
```

В этом примере отключён автоматический разбор свойств компонентов для
TypeScript 7. Декораторы и провайдеры React можно добавить в
`.storybook/preview.tsx`. Для файлов из `public/` добавьте
`staticDirs: ["../public"]` в `main.ts`, если такой каталог есть.

Пример `src/Badge.stories.tsx`, если remote экспортирует `./Badge` по умолчанию.

```tsx
import Badge from "@demo/widgets/Badge";

export default { title: "Catalog/Badge" };
export const Basic = () => <Badge />;
```

## Разработка

```sh
pnpm exec chef storybook
pnpm exec chef storybook --port 6100 --mode staging
```

По умолчанию откройте `http://localhost:6006/`. Для `dev.host`, отличного от
`localhost`, используется `127.0.0.1`. Внешний порт задаётся опцией плагина
`port` или флагом `--port`, который имеет приоритет. Занятый порт приводит
к ошибке. По умолчанию загружается `.env.development`. Флаг `--mode` меняет
окружение, при этом Storybook продолжает работать в режиме разработки.

Elysia принимает запросы браузера. Действуют `server.modules`, локальный
`chef.server.ts`, `backends` и при включённой Federation прокси remotes,
включая `federation.devOrigin`. Обычные серверные маршруты и служебные пути
прокси учитывают `basePath`. Интерфейс Storybook открывается с корня.
Оставьте свободными пути Storybook, включая `/iframe.html`, `/index.json`,
`/storybook-server-channel` и `/rsbuild-hmr`. При наличии backend с `from: "/"`
плагин отклоняет запуск, поскольку прокси перекрыл бы интерфейс. Политика `security.csp` сохраняется. Ограничения на
iframe и inline-скрипты могут помешать запуску Storybook.

Из компонента вызывайте `fetch("/api/me")` и `new WebSocket("/api/socket")`.
Тогда браузер отправит подходящие cookies через Elysia. Используйте тот же
хост, на котором проходили авторизацию. Cookies для `localhost` и
`127.0.0.1` различаются. Прокси сохраняет `Set-Cookie`, включая исходные
`Path` и `Domain`. Прямые запросы на адрес стенда обходят локальный прокси.

Storybook работает в отдельном процессе Bun на внутреннем порту.
Chef подключает к его Rsbuild React, Sass, CSS Modules, переменные
`PUBLIC_*`, `runtimeConfig`, алиасы `resolve.alias` из `rsbuild.configure`
и Tailwind 3 при наличии плагина и конфига. Изменения остальных полей в
`rsbuild.configure` и произвольные плагины сборки приложения не переносятся.

### Собственный rsbuildFinal

Сохраните свой `rsbuildFinal`, если он нужен. Chef дополнит возвращённую
конфигурацию через `mergeRsbuildConfig`. Если в проекте остались
`rsbuildFinal: chefRsbuild` и импорт из `@micro-chef/plugin-storybook/preview`,
их можно удалить. Явный вызов по-прежнему поддерживается, например, если
нужно изменить результат после применения настроек Chef. Плагины повторно
не добавляются.

Если TypeScript показывает `TS2322` на явном `chefRsbuild`, проверьте версии
`@rsbuild/core`. Версии `2.3.0` в приложении и `2.3.6` в плагине дают
несовместимые типы `RsbuildConfig`. Удалите явное подключение или установите
в приложении `@rsbuild/core@2.3.6`.

### Если сборка завершилась, а Storybook не открылся

Если стек `write EPIPE` указывает на `process.send` из
`@micro-chef/plugin-storybook/dist/preview.js`, обновите плагин в приложении.
В старой версии Node отправлял сигнал готовности через IPC.

Chef ждёт до 60 секунд ответа внутреннего сервера на запрос `/iframe.html`.
При таймауте запустите `pnpm exec chef storybook --debug` и проверьте
указанный в логе адрес на `127.0.0.1` во время ожидания. Внутренний порт
меняется при каждом запуске.

Если Chef сообщает, что настройки не применились, проверьте
`framework: "storybook-react-rsbuild"` в `.storybook/main.ts` и версии
установленных пакетов. Плагин использует внутренний API Storybook 11.

### Federation

В режиме Federation preview потребляет remotes, использует `shared` и
`runtimePlugins`. Вход приложения, `exposes` и генерация типов для
Storybook не нужны. При необходимости получите типы командой `chef types`.
Fast Refresh обновляет локальные компоненты. Сквозной HMR удалённого
приложения не гарантируется.

## Статическая сборка

```sh
pnpm exec chef storybook-build
```

Storybook записывает статику в `storybook-static/`. По умолчанию берётся
окружение `production`. Значения публичного `runtimeConfig` встраиваются
во время сборки. В статике нет сервера Elysia и dev-прокси. При размещении
обеспечьте доступ к API и production-адресам remotes.
