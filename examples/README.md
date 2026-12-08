# Примеры

Адреса разработки указаны в `dev.host/port`, production — в `server.host/port`.
В примерах значения совпадают для удобства переключения между dev и preview;
секции независимы и могут использовать разные адреса.

После `pnpm install --frozen-lockfile` и `pnpm build:packages` из корня:

- Remote: `pnpm --filter @micro-chef-example/remote dev`, порт 3001.
- Host: `pnpm --filter @micro-chef-example/host dev`, порт 3000.
- Сторонняя команда: `pnpm --filter @micro-chef-example/host exec chef diagnostics --verbose`.
- Полная справка: `pnpm --filter @micro-chef-example/host exec chef help --project`.

Оба сервера запускаются отдельными процессами. Откройте http://127.0.0.1:3000/: host рендерит React-компонент `@admin/remote/Counter`. Кнопка меняет состояние через `useState`; remote можно открыть отдельно на http://127.0.0.1:3001/.

Для preview остановите dev, выполните `build` для remote и host, затем `preview` для каждого. Порты сохранены, чтобы remote URL оставался стабильным. Host использует `{ name: "@admin/remote", entry: "http://127.0.0.1:3001/mf-manifest.json" }`, поскольку локальные серверы работают на разных портах. Для одного домена задайте host `basePath: "/admin/host"`, remote `basePath: "/admin/remote"`, замените remote на строку `"@admin/remote"` и направьте эти префиксы на соответствующие сборки. По умолчанию оба приложения обслуживаются из корня своих origin. Manifest находится в корне каждой сборки, папки `admin/remote` внутри dist создавать не нужно. `assetPrefix: "auto"` позволяет загружать чанки от адреса manifest.

CORS remote разрешает только origin host. React и React DOM явно объявлены singleton в shared обоих приложений. Пример команды показывает lazy handler: `diagnostics` не импортирует Rsbuild/MF backend.

## Elysia

Host регистрирует `/api/health` через `routes` в `chef.server.ts`. Маршрут работает в dev и production preview. После build можно запустить `bun --no-env-file dist/server/index.js` из каталога host/remote; переносится весь dist. См. [сервер](../docs/SERVER.md).

## React

Официальный `@rsbuild/plugin-react` входит в Micro Chef и автоматически подключается backend при build/dev. В проектах нет его зависимости или ручной регистрации; `rsbuild.configure` у remote нужен только для CORS.

`src/index.ts` асинхронно импортирует `bootstrap.tsx`, чтобы shared runtime был готов до рендеринга. Host загружает remote через `React.lazy` и `Suspense`. `tsconfig.json` подключает скачанные типы из `@mf-types`; `remotes.d.ts` оставлен как минимальный контракт для проверки репозитория до первого запуска remote. Полная проверка сгенерированных типов без заглушек есть в интеграционных тестах. После запуска remote выполните `pnpm --filter @micro-chef-example/host types`; для отдельной генерации архива remote — `pnpm --filter @micro-chef-example/remote types`. Автоматическая генерация и скачивание включены в dev/build; отключение — `CHEF_TYPES_DISABLED=true` в `.env`.

Локальный Fast Refresh сохраняет состояние компонента. Сквозное обновление remote внутри открытого host не гарантируется: после изменений remote при необходимости перезагрузите host. SSR не добавлен.

В dev абсолютный entry remote автоматически проходит через origin host.
CORS в конфиге remote нужен для прямого доступа в preview. Для remotes по имени
или с entry от `/` задайте `federation.devOrigin` — общий адрес стенда; абсолютный
entry конкретного remote имеет приоритет.
