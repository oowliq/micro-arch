# Примеры

После `pnpm install --frozen-lockfile` и `pnpm build:packages` из корня:

- Remote: `pnpm --filter @micro-arch-example/remote dev`, порт 3001.
- Host: `pnpm --filter @micro-arch-example/host dev`, порт 3000.
- Сторонняя команда: `pnpm --filter @micro-arch-example/host exec arch diagnostics --verbose`.
- Полная справка: `pnpm --filter @micro-arch-example/host exec arch help --project`.

Оба сервера запускаются отдельными процессами. Откройте http://127.0.0.1:3000: текст «Hello from the remote» приходит из exposed модуля `remote/mount`.

Для preview остановите dev, выполните `build` для remote и host, затем `preview` для каждого. Порты сохранены, чтобы remote URL оставался стабильным. Конфиги примеров содержат локальные endpoints: перед деплоем задайте реальные `remotes` и `output.assetPrefix`.

CORS remote разрешает только origin host. React/Vue не нужны. Пример команды показывает lazy handler: `diagnostics` не импортирует Rsbuild/MF backend.
