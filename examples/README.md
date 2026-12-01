# Примеры

После `pnpm install --frozen-lockfile` и `pnpm build:packages` из корня:

- Remote: `pnpm --filter @micro-arch-example/remote dev`, порт 3001.
- Host: `pnpm --filter @micro-arch-example/host dev`, порт 3000.
- Сторонняя команда: `pnpm --filter @micro-arch-example/host exec arch diagnostics --verbose`.
- Полная справка: `pnpm --filter @micro-arch-example/host exec arch help --project`.

Оба сервера запускаются отдельными процессами. Откройте http://127.0.0.1:3000/admin/host/: текст «Hello from the remote» приходит из exposed модуля `@admin/remote/mount`.

Для preview остановите dev, выполните `build` для remote и host, затем `preview` для каждого. Порты сохранены, чтобы remote URL оставался стабильным. Host использует `{ name: "@admin/remote", entry: "http://127.0.0.1:3001/admin/remote/mf-manifest.json" }`, поскольку локальные серверы работают на разных портах. На одном домене замените remote на строку `"@admin/remote"` и направьте `/admin/host/` и `/admin/remote/` на соответствующие сборки. Manifest находится в корне каждой сборки, папки `admin/remote` внутри dist создавать не нужно. `assetPrefix: "auto"` позволяет загружать чанки от адреса manifest.

CORS remote разрешает только origin host. React/Vue не нужны. Пример команды показывает lazy handler: `diagnostics` не импортирует Rsbuild/MF backend.

## Elysia

Host регистрирует `/api/health` через `server.configure` в общем конфиге. Маршрут работает в dev и production preview. После build можно запустить `bun --no-env-file dist/server/index.js` из каталога host/remote; переносится весь dist. См. [сервер](../docs/SERVER.md).
