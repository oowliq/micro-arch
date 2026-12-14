---
title: TanStack Router
description: Автоматическое подключение генерации маршрутов TanStack Router в Chef.
---

`@micro-chef/plugin-tanstack-router` — отдельный Chef-плагин для React.
Подключите его в `plugins` приложения или общего пресета:

```ts
import { defineConfig } from "@micro-chef/cli";
import { createTanStackRouterPlugin } from "@micro-chef/plugin-tanstack-router";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  plugins: [createTanStackRouterPlugin()],
});
```

Плагин проверяет `package.json` в корне приложения. Если `@tanstack/react-router`
объявлен в `dependencies`, `devDependencies`, `peerDependencies` или
`optionalDependencies`, в `chef build` и `chef dev` подключается официальный
`@tanstack/router-plugin/rspack`. Транзитивные зависимости и соседние пакеты
workspace не активируют плагин. Без manifest или зависимости настройки не меняются.
Help, preview и остальные команды не запускают генератор.

Bundler plugin поставляется внутри Chef-пакета, отдельно устанавливать его
в приложение не требуется. Сам `@tanstack/react-router` устанавливается в
приложении; проверенная связка — router-plugin 1.170.1 и react-router 1.171.0.
Пакеты Micro Chef пока не опубликованы; используйте локальные tarballs по
[инструкции установки](/getting-started/installation/).

По умолчанию файлы маршрутов находятся в `src/routes`, дерево генерируется в
`src/routeTree.gen.ts`, автоматическое разделение компонентов на чанки включено.
В dev новые файлы маршрутов обнаруживаются автоматически. Конфигурация
`tsr.config.json` читается из корня приложения, включая запуск с `--root`.
Пути маршрутов, дерева и файла виртуальных маршрутов разрешаются от этого корня.

Настройки фабрики имеют приоритет над `tsr.config.json`:

```ts
createTanStackRouterPlugin({
  routesDirectory: "./src/pages",
  generatedRouteTree: "./src/routes.gen.ts",
  autoCodeSplitting: false,
});
```

Опции типизированы публичным `TanStackRouterOptions` на основе API TanStack;
`target` фиксирован в `react`. Явное `autoCodeSplitting: false` сохраняется
и в фабрике, и в JSON-конфиге. Для маршрутов, полностью описанных вручную в коде,
этот плагин не нужен: он предназначен для файловой маршрутизации.

Существующие `tools.rspack` сохраняются. Удалите прежнее ручное подключение
`tanstackRouter` из настроек сборщика, чтобы генератор не регистрировался дважды.
После изменения настроек перезапустите dev. Сгенерированное дерево исключите
из форматирования и lint.

Подробнее: [официальная интеграция TanStack Router с Rsbuild](https://tanstack.com/router/latest/docs/installation/with-rspack).
