# Micro Arch

Модульный CLI для микрофронтендов на Rsbuild и Module Federation 2. Проект описывает настройки в `arch.config.ts`; стандартный пресет собирает техническую конфигурацию и предоставляет `arch build`, `arch dev`, `arch preview`. Arch-плагины могут добавлять собственные команды.

MVP реализован. Пакеты ещё не опубликованы; имена `@micro-arch/*` рабочие. Проверенный локально стек: Bun 1.4.5, pnpm 12.25.1, TypeScript 7.0.2, Rsbuild 2.3.6, MF-плагин 2.9.4, macOS arm64.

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

`pnpm check` выполняет полный набор, включая форматирование и упаковку. В pnpm-workspace.yaml сохранён release-age порог 1440 минут с исключениями только для закреплённых версий начального графа зависимостей. Turborepo сам собирает зависимости перед проверками: subprocess-тесты и примеры используют `dist`, unit-тесты — исходники. На Linux для Chromium могут понадобиться системные зависимости: `pnpm exec playwright install --with-deps chromium`.

Оба примера можно запустить одним `pnpm dev` через Turborepo. Или в двух терминалах:

```sh
pnpm --filter @micro-arch-example/remote dev
pnpm --filter @micro-arch-example/host dev
```

Откройте `http://127.0.0.1:3000/admin/host/`: host загрузит модуль remote с порта 3001. Для production preview сначала выполните `build` для обоих примеров, затем `preview` в отдельных терминалах. [Подробнее о примерах](examples/README.md).

## Инструменты

- **Bun** — runtime, тесты и единственный форматтер (`pnpm format`, `pnpm format:check`). В закреплённом Bun 1.4.5 есть `bun fmt`; команды `bun lint` в проверенном бинарнике нет.
- **Biome** — только линтер (`pnpm lint`); его форматтер отключён. Правила требуют блоков у условий и циклов. Prettier удалён.
- **pnpm** — зависимости и workspace, единственный lockfile.
- **Turborepo** — порядок сборки пакетов, кеш JS/declarations, typecheck и unit-тестов. `pnpm build` собирает четыре пакета. Интеграции, браузеры и установка tarballs не кешируются. App dev/build передают shell-переменные `PUBLIC_*`; дополнительные переменные для конфигурации разрешаются явно в `turbo.json`.
- **TypeScript** — проверка типов и выпуск `.d.ts`.
- **Zod** — runtime-валидация `arch.config.ts`: ошибки содержат путь поля, а не дамп входных значений.
- **Commander** — глобальные и командные options, типы значений и справка. Плагины регистрируют команды через независимый контракт Core.

Старый импорт `micro-arch` заменён на `@micro-arch/cli`; `@micro-arch/rsbuild` — на `@micro-arch/plugin-rsbuild`; `@micro-arch/federation` — на `@micro-arch/plugin-module-federation`. Имя executable осталось `arch`.

## Логи

Все сообщения Micro Arch, справка и ошибки конфигурации — на русском. Единый логгер на Consola используется CLI, Arch-плагинами, Rsbuild и инфраструктурной консолью Rspack:

```text
ИНФО  micro-arch / catalog / Rsbuild › Сборка началась…
ГОТОВО  micro-arch / catalog / Rsbuild › Сборка завершена за 0.12 с
ИНФО  micro-arch / catalog / Rsbuild › Адрес сервера: http://localhost:3000/
```

Цвета включаются для интерактивного терминала. В CI, pipe и при `NO_COLOR` вывод обычный, без ANSI и анимации. Ошибки/предупреждения идут в stderr, обычные события — в stdout. `--debug` включает подробности; help/version выводятся без префикса.

В плагинах используйте `ctx.logger.info`, `warn`, `error`; дополнительно доступны `debug`, `success`, `child` у стандартного логгера. Для собственного экземпляра есть `createArchLogger` из `@micro-arch/cli` или `@micro-arch/core`. Rsbuild-плагины используют `api.logger`. Настройка Rsbuild `logLevel` сохраняет действие, включая сводку файлов и адреса серверов.

Служебные статусы сборщика переведены, исходные code frames и произвольная диагностика сторонних плагинов сохраняются без изменения. Прямые вызовы `console` внутри стороннего кода глобально не перехватываются. [Устройство логгера](docs/LOGGING.md).

## Windows

Windows x64 — обязательная целевая платформа. Нужны Bun 1.4.5, pnpm 12.25.1 и Node.js для инструментов. Команды одинаковы в PowerShell и cmd:

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @micro-arch-example/host exec arch diagnostics --verbose
pnpm dev
```

WSL и Git Bash для этих команд не требуются по устройству CLI. pnpm создаёт `arch.cmd` и `arch.ps1`; package smoke проверяет оба launcher, включая запуск из каталога с пробелами. CI на `windows-2025` выполняет сборку, типы, lint, integration/browser и packaging. До первого успешного Windows CI запуск на этой ОС остаётся неподтверждённым.

Для штатной остановки сервера используйте Ctrl+C. Принудительное завершение через Task Manager или process.kill не гарантирует cleanup. POSIX-тесты доставки SIGINT/SIGTERM запускаются только на Linux/macOS; логика обработчиков проверяется отдельно на всех ОС.

Ошибка `ERR_PNPM_TARBALL_HTTP_STATUS` с HTTP 404 из корпоративного Nexus означает недоступный tarball в registry. Поддержка Windows эту ошибку не исправляет; сначала должна успешно завершиться установка зависимостей.

## Конфигурация проекта

После подключения локального пакета `@micro-arch/cli`:

```ts
import { defineConfig } from "@micro-arch/cli";

export default defineConfig({
  app: { scope: "admin", name: "catalog" },
  server: { port: 3001 },
  federation: {
    exposes: { "./mount": "./src/mount.ts" },
    remotes: [
      "@admin/contracts",
      { name: "@admin/reports", entry: "/custom/reports/mf-manifest.json" },
    ],
    shared: {},
  },
});
```

- `app.scope` и `app.name` обязательны, в том числе при `federation: false`. Публичное имя — `@scope/name`; значения содержат строчные латинские буквы, цифры, дефис или underscore и начинаются с буквы/цифры. Entry по умолчанию `./src/index.ts`.
- `remotes: ["@admin/contracts"]` подключает `/admin/contracts/mf-manifest.json` на текущем origin. Объект `{ name, entry }` переопределяет полный путь до manifest; допускается путь от `/` или абсолютный HTTP(S) URL. Дубликаты имён и пути относительно страницы отклоняются. Путь entry должен заканчиваться на `.json` (query string допустим): так MF 2.9.4 распознаёт manifest. Импорт expose `./mount`: `import("@admin/contracts/mount")`.
- Dev/preview по умолчанию обслуживают приложение под `/scope/name/`. В production внешний сервер или reverse proxy размещает содержимое `dist` под этим путём; Arch не создаёт proxy. Другой собственный путь задаётся через `rsbuild.configure`: `config.server = { ...config.server, base: "/custom/reports/" }`.
- `dev.assetPrefix` и `output.assetPrefix` по умолчанию `auto`: чанки загружаются относительно entry, сохраняя origin remote. Для другого сервера в dev задайте `entry: "http://localhost:3002/admin/contracts/mf-manifest.json"` и разрешите origin host через CORS remote. Явные assetPrefix сохраняются; их соответствие месту размещения обеспечивает проект.
- Scoped имя используется в импортах и логах; внутреннее имя контейнера MF кодируется в JS-совместимый идентификатор без коллизий.
- `server`: port `3000`, host `localhost`. Занятый порт вызывает ошибку.
- `output`: dir `dist`, assetPrefix `auto`. Каталог вывода должен находиться внутри root с учётом symlink, отличаться от root и не содержать source entry.
- `federation: false` отключает MF. Включённый MF создаёт `mf-manifest.json`; генерация и скачивание federation-типов отключены в MVP.
- `shared` задаётся явно. Framework не выбирается автоматически.
- Допускается async factory `defineConfig(async ({ root, command, mode }) => ({ ... }))`.
- `plugins` — явно импортируемые Arch-плагины. Дополнительные поля верхнего уровня отклоняются.

Пути вычисляются от `--root` или cwd. `--config` задаёт файл относительно root, не меняет root и не запускает поиск в родительских папках. Конфигурация загружается один раз, её изменение требует перезапуска Arch.

## Команды

| Команда               | Назначение                          | Опции                           |
| --------------------- | ----------------------------------- | ------------------------------- |
| `arch build`          | Собрать production assets           | `--out-dir`                     |
| `arch dev`            | Запустить dev server                | `--port`, `--host`              |
| `arch preview`        | Обслуживать существующую сборку     | `--port`, `--host`, `--out-dir` |
| `arch help --project` | Показать команды проекта и плагинов | загружает конфигурацию          |

Общие опции: `--root`, `--config`, `--mode`, `--help`, `--version`, `--debug`. Глобальные `--help`/`--version` работают без проекта; `arch <command> --help` исполняет конфигурацию и setup плагинов, но не handler или сборщик. Preview сам не собирает проект.

`--mode` выбирает `.env.<mode>`: по умолчанию `development` для dev и `production` для остальных команд. Имена `development`/`production` также определяют режим компилятора; пользовательский mode, например `staging`, сохраняет development-компиляцию для dev и production для build/preview.

Приоритет env: окружение процесса → `.env.<mode>.local` → `.env.<mode>` → `.env.local` → `.env`. В браузер передаются только переменные `PUBLIC_*`. Bin отключает автоматическую загрузку env самим Bun. При прямом запуске JS используйте `bun --no-env-file packages/cli/bin/arch.js ...`; обычный `bun bin.js` предварительно загрузит env и изменит приоритеты.

## Плагины

```ts
import { definePlugin } from "@micro-arch/cli";

export const diagnostics = () =>
  definePlugin({
    id: "acme:diagnostics",
    apiVersion: 1,
    setup(api) {
      api.commands.register({
        name: "diagnostics",
        description: "Проверить проект",
        options: { verbose: { type: "boolean", default: false } },
        load: () => import("./diagnostics-command"),
      });
    },
  });
```

Handler экспортирует `async run(ctx, options)`. В `ctx` доступны `root`, `command`, `mode`, `app`, readonly `config`, `logger`, `signal`, `onDispose`. Регистрируйте cleanup сразу после создания ресурса. Для типизации полной конфигурации используйте `CommandContext<ResolvedArchConfig>`; обычные команды могут обходиться общим `ctx.app`.

`requires` задаёт обязательные зависимости; `before`/`after` — порядок между присутствующими плагинами. Дубликаты id/команд/aliases и циклы запрещены. Setup синхронный и только регистрирует возможности. Hooks: `beforeCommand`, `afterCommand`, `onCommandError`. Регистрация закрывается после setup.

Arch-плагин расширяет CLI и lifecycle. Rsbuild-плагин расширяет сборку. Для второго используйте `rsbuild.configure` или `api.extensions.contribute(rsbuildConfigPoint, ...)` из `@micro-arch/plugin-rsbuild`. Полный пример отдельной команды — [examples/command-plugin](examples/command-plugin/plugin.ts).

## Расширенная настройка

```ts
rsbuild: {
  configure(config) {
    config.server = {
      ...config.server,
      cors: { origin: ['http://127.0.0.1:3000'] },
    };
  },
}
```

Без явного allowlist cross-origin доступ не разрешён. Callback может изменять draft либо вернуть новый RsbuildConfig, в том числе асинхронно. Root, mode, strictPort, явные CLI overrides и управляемый MF-плагин защищены проверками. Native hooks проверяются после нормализации и в конце onBeforeCreateCompiler, до открытия портов/сборки. Это защита от ошибок конфигурации, не sandbox доверенного кода.

## React

React подключается явно в проекте. Установите `react`, `react-dom`, а для разработки — `@rsbuild/plugin-react`, `@types/react` и `@types/react-dom`. Проверенный набор: React/React DOM 19.3.1, React-плагин 2.1.1 с Rsbuild 2.3.6.

```ts
import { defineConfig } from "@micro-arch/cli";

export default defineConfig({
  app: { scope: "admin", name: "catalog" },
  federation: {
    shared: {
      react: { singleton: true, requiredVersion: "^19.3.1" },
      "react-dom": { singleton: true, requiredVersion: "^19.3.1" },
    },
  },
  rsbuild: {
    async configure(config) {
      const { pluginReact } = await import("@rsbuild/plugin-react");
      config.plugins = [...(config.plugins ?? []), pluginReact()];
    },
  },
});
```

Для TypeScript задайте `jsx: "react-jsx"` в tsconfig.json. Оставьте в `src/index.ts` вызов `import("./bootstrap")`, а JSX и `createRoot` разместите в `src/bootstrap.tsx`. Асинхронный вход позволяет MF подготовить shared зависимости. В host и remote задавайте shared явно; Rsbuild-плагин нельзя помещать в верхнеуровневый массив Arch `plugins`.

[Примеры host/remote](examples/README.md) показывают remote React-компонент с hooks, lazy-загрузку и локальный Fast Refresh. Для приложения без federation задайте `federation: false`. Автоматического выбора framework и SSR нет.

## Сервер

Elysia настраивается через `server.configure(app, context)` в `arch.config.ts`. `arch dev` обслуживает фронт с HMR; `arch build` выпускает frontend и `dist/server/index.js`; `arch preview` запускает готовый результат. Production: `bun --no-env-file dist/server/index.js`. [Конфигурация и поставка сервера](docs/SERVER.md).

## Архитектура и ограничения

| Пакет                                  | Ответственность                                                      |
| -------------------------------------- | -------------------------------------------------------------------- |
| `@micro-arch/core`                     | Контракты, граф плагинов, реестр команд, lifecycle и ресурсы         |
| `@micro-arch/cli`                      | Launcher `arch`, Commander, Zod, `defineConfig` и стандартный пресет |
| `@micro-arch/plugin-elysia`            | Elysia, server.configure, dev-мост и production runtime              |
| `@micro-arch/plugin-rsbuild`           | Build/dev/preview, композиция Rsbuild и проверки настроек            |
| `@micro-arch/plugin-module-federation` | MF2 contributor, manifest и защита управляемого плагина              |

Core не импортирует backend. Сборщик загружается только при выполнении сборочной команды.

SSR, деплой, оркестрация нескольких проектов, сквозной remote HMR и другие сборщики не входят в MVP. Windows x64 входит в целевые платформы вместе с Linux/macOS; в CI добавлен Windows runner. Фактический Windows-прогон пока не выполнен, поэтому совместимость ещё не подтверждена. CLI выполняется под Bun, не под Node.js. В текущем upstream-графе остаются два peer warning для optional WASM dependencies `@emnapi/core/runtime`; native macOS arm64 и browser smoke проверены.

- [AGENTS.md](AGENTS.md) — контекст и правила работы.
- [Рефакторинг](docs/REFACTOR.md) — актуальная структура и инструменты.
- [Архитектура](docs/superpowers/specs/2026-12-01-micro-arch-design.md) — принятые решения.
- [План](docs/superpowers/plans/2026-12-01-micro-arch-mvp.md) — этапы и проверки.
- [STATUS.md](docs/STATUS.md) — фактический прогресс и ограничения.
