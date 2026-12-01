# Micro Arch

Модульный CLI для микрофронтендов на Rsbuild и Module Federation 2. Проект описывает настройки в `arch.config.ts`; стандартный пресет собирает техническую конфигурацию и предоставляет `arch build`, `arch dev`, `arch preview`. Arch-плагины могут добавлять собственные команды.

MVP реализован. Пакеты ещё не опубликованы; имена `micro-arch` и `@micro-arch/*` рабочие. Проверенный локально стек: Bun 1.4.5, pnpm 12.25.1, TypeScript 7.0.2, Rsbuild 2.3.7, MF-плагин 2.9.5, macOS arm64.

## Разработка репозитория

Нужны Bun 1.4.5, pnpm 12.25.1 и Node.js для pnpm/инструментов (CLI Arch выполняется под Bun).

```sh
pnpm install --frozen-lockfile
pnpm build:packages
pnpm typecheck
pnpm test
pnpm exec playwright install chromium
pnpm test:browser
pnpm verify:package
```

`pnpm check` выполняет полный набор, включая форматирование и упаковку. В pnpm-workspace.yaml сохранён release-age порог 1440 минут с исключениями только для закреплённых версий начального графа зависимостей. Перед интеграционными тестами пересобирайте пакеты: subprocess-тесты и примеры используют `dist`, unit-тесты — исходники. На Linux для Chromium могут понадобиться системные зависимости: `pnpm exec playwright install --with-deps chromium`.

В двух терминалах:

```sh
pnpm --filter @micro-arch-example/remote dev
pnpm --filter @micro-arch-example/host dev
```

Откройте `http://127.0.0.1:3000`: host загрузит модуль remote с порта 3001. Для production preview сначала выполните `build` для обоих примеров, затем `preview` в отдельных терминалах. [Подробнее о примерах](examples/README.md).

## Конфигурация проекта

После подключения локального пакета `micro-arch`:

```ts
import { defineConfig } from 'micro-arch';

export default defineConfig({
  app: { name: 'catalog' },
  server: { port: 3001 },
  federation: {
    exposes: { './mount': './src/mount.ts' },
    remotes: { account: 'account@http://localhost:3002/mf-manifest.json' },
    shared: {},
  },
});
```

- `app.name` обязателен и задаёт идентичность federation. Entry по умолчанию `./src/index.ts`.
- `server`: port `3000`, host `localhost`. Занятый порт вызывает ошибку.
- `output`: dir `dist`, assetPrefix `auto`. Каталог вывода должен находиться внутри root с учётом symlink, отличаться от root и не содержать source entry.
- `federation: false` отключает MF. Включённый MF создаёт `mf-manifest.json`; генерация и скачивание federation-типов отключены в MVP.
- `shared` задаётся явно. Framework не выбирается автоматически.
- Допускается async factory `defineConfig(async ({ root, command, mode }) => ({ ... }))`.
- `plugins` — явно импортируемые Arch-плагины. Дополнительные поля верхнего уровня отклоняются.

Пути вычисляются от `--root` или cwd. `--config` задаёт файл относительно root, не меняет root и не запускает поиск в родительских папках. Конфигурация загружается один раз, её изменение требует перезапуска Arch.

## Команды

| Команда | Назначение | Опции |
| --- | --- | --- |
| `arch build` | Собрать production assets | `--out-dir` |
| `arch dev` | Запустить dev server | `--port`, `--host` |
| `arch preview` | Обслуживать существующую сборку | `--port`, `--host`, `--out-dir` |
| `arch help --project` | Показать команды проекта и плагинов | загружает конфигурацию |

Общие опции: `--root`, `--config`, `--mode`, `--help`, `--version`, `--debug`. Глобальные `--help`/`--version` работают без проекта; `arch <command> --help` исполняет конфигурацию и setup плагинов, но не handler или сборщик. Preview сам не собирает проект.

`--mode` выбирает `.env.<mode>`: по умолчанию `development` для dev и `production` для остальных команд. Имена `development`/`production` также определяют режим компилятора; пользовательский mode, например `staging`, сохраняет development-компиляцию для dev и production для build/preview.

Приоритет env: окружение процесса → `.env.<mode>.local` → `.env.<mode>` → `.env.local` → `.env`. В браузер передаются только переменные `PUBLIC_*`. Bin отключает автоматическую загрузку env самим Bun. При прямом запуске JS используйте `bun --no-env-file packages/micro-arch/dist/bin.js ...`; обычный `bun bin.js` предварительно загрузит env и изменит приоритеты.

## Плагины

```ts
import { definePlugin } from 'micro-arch';

export const diagnostics = () => definePlugin({
  id: 'acme:diagnostics',
  apiVersion: 1,
  setup(api) {
    api.commands.register({
      name: 'diagnostics',
      description: 'Проверить проект',
      options: { verbose: { type: 'boolean', default: false } },
      load: () => import('./diagnostics-command'),
    });
  },
});
```

Handler экспортирует `async run(ctx, options)`. В `ctx` доступны `root`, `command`, `mode`, `app`, readonly `config`, `logger`, `signal`, `onDispose`. Регистрируйте cleanup сразу после создания ресурса. Для типизации полной конфигурации используйте `CommandContext<ResolvedArchConfig>`; обычные команды могут обходиться общим `ctx.app`.

`requires` задаёт обязательные зависимости; `before`/`after` — порядок между присутствующими плагинами. Дубликаты id/команд/aliases и циклы запрещены. Setup синхронный и только регистрирует возможности. Hooks: `beforeCommand`, `afterCommand`, `onCommandError`. Регистрация закрывается после setup.

Arch-плагин расширяет CLI и lifecycle. Rsbuild-плагин расширяет сборку. Для второго используйте `rsbuild.configure` или `api.extensions.contribute(rsbuildConfigPoint, ...)` из `@micro-arch/rsbuild`. Полный пример отдельной команды — [examples/command-plugin](examples/command-plugin/plugin.ts).

## Расширенная настройка

```ts
rsbuild: {
  configure(config) {
    config.server!.cors = { origin: ['http://127.0.0.1:3000'] };
  },
}
```

Без явного allowlist cross-origin доступ не разрешён. Callback может изменять draft либо вернуть новый RsbuildConfig, в том числе асинхронно. Root, mode, strictPort, явные CLI overrides и управляемый MF-плагин защищены проверками. Native hooks проверяются после нормализации и в конце onBeforeCreateCompiler, до открытия портов/сборки. Это защита от ошибок конфигурации, не sandbox доверенного кода.

## Архитектура и ограничения

`core` — контракты и lifecycle; `cli` — аргументы и process signals; `rsbuild` — backend; `federation` — MF contributor; `micro-arch` — полная схема и стандартный пресет. Core не импортирует backend. Сборщик загружается только при выполнении сборочной команды.

SSR, деплой, оркестрация нескольких проектов, сквозной remote HMR и другие сборщики не входят в MVP. Windows и запуск CLI под Node.js пока не поддерживаются. CI для Linux/macOS добавлен, но удалённый запуск ещё не выполнен. В текущем upstream-графе остаются два peer warning для optional WASM dependencies `@emnapi/core/runtime`; native macOS arm64 и browser smoke проверены.

- [AGENTS.md](AGENTS.md) — контекст и правила работы.
- [Архитектура](docs/superpowers/specs/2026-12-01-micro-arch-design.md) — принятые решения.
- [План](docs/superpowers/plans/2026-12-01-micro-arch-mvp.md) — этапы и проверки.
- [STATUS.md](docs/STATUS.md) — фактический прогресс и ограничения.
