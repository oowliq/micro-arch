# Сервер Elysia

Micro Chef создаёт сервер автоматически. Весь пользовательский код настройки находится в `chef.config.ts`; отдельный серверный entrypoint писать не нужно.

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "admin", name: "host" },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.PORT ?? 3000),
    configure(app, context) {
      return app.get("/api/health", () => ({ status: "ok" }));
    },
  },
});
```

`configure` получает Elysia и контекст `{ command, mode, logger }`. Допускается async-функция, возврат расширенного приложения либо изменение переданного экземпляра без возврата. Здесь можно подключать Elysia-плагины и API. `listen`/`stop` выполняет Chef. Для декларативных HTTP-прокси используйте верхнеуровневый `backends`.

## Серверный Chef-плагин

По умолчанию CLI регистрирует `createElysiaPlugin()` (`id: "chef:elysia"`, `apiVersion: 1`). Плагин синхронно добавляет провайдер в `serverProviderPoint` из `@micro-chef/server`. Elysia, AST-инструменты и серверные handlers импортируются лениво. `--help`, `--version` и сторонние команды не запускают сервер.

Сервер определяется составом Chef-плагинов. Пользовательский `preset` полностью заменяет стандартный набор; `plugins` дополняет выбранный пресет. Пресет — массив `ChefPlugin`. Чтобы заменить Elysia, соберите свой набор без неё и зарегистрируйте выбранный `ServerProvider`. Например, локальный модуль `server-provider` экспортирует реализацию контракта:

```ts
import { defineConfig, definePlugin } from "@micro-chef/cli";
import { createRsbuildPlugin } from "@micro-chef/plugin-rsbuild";
import { serverProviderPoint } from "@micro-chef/server";
import { provider } from "./server-provider";

const companyServer = definePlugin({
  id: provider.id,
  apiVersion: 1,
  setup(api) {
    api.extensions.contribute(serverProviderPoint, (providers) => [
      ...providers,
      provider,
    ]);
  },
});

export default defineConfig({
  app: { scope: "admin", name: "host" },
  preset: [createRsbuildPlugin(), companyServer],
  server: { host: "127.0.0.1", port: 3000 },
});
```

Для общего корпоративного набора вынесите массив в фабрику и задайте `preset: companyPreset()`. Дополнительные плагины указываются через `plugins`. Все они участвуют в едином графе id/apiVersion/requires/before/after и проверках конфликтов команд. `preset: []` — пустой набор; отсутствие `preset` включает стандартный. В собственный набор MF нужно включать явно, если он необходим.

Добавление второго серверного провайдера вызывает ошибку при build/dev/preview. Отсутствие провайдера тоже вызывает ошибку до создания сборщика. Help выполняет только setup, без выбора и запуска провайдера. Поле `serverPlugin` удалено и отклоняется схемой.

`@micro-chef/server` использует Core, Zod и стандартные типы Node HTTP. Общая `backendsSchema` принадлежит серверному пакету: CLI включает её в полную схему `ChefConfig`, а standalone проверяет runtime-конфигурацию через `normalizeBackends`. Core по-прежнему не знает про серверы. Контракт:

| Метод провайдера  | Вход и ответственность                                                                                                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build(input)`    | После frontend-сборки получает `configFile`, фактический `outputDirectory` и `settings`: base, host/port, mode, CORS origins, headers и silent. Создаёт собственный production-артефакт.        |
| `startDev(input)` | Получает resolved `server`, контекст command/mode/logger, `backends`, `websocketPath` и `bridge` (middleware, подключение WebSocket, afterListen). Возвращает `ServerHandle`.                   |
| `preview(input)`  | Получает `outputDirectory`, `signal` и явные host/port overrides с logger/command. Запускает свой готовый артефакт без компилятора; перед запуском проверяет отмену после асинхронных загрузок. |

`ServerHandle.close()` освобождает серверные ресурсы; необязательный `onError(listener)` возвращает функцию отписки для ошибок после запуска. При неуспешном startup провайдер сам освобождает частично созданные ресурсы. При успешном startup командный lifecycle закрывает провайдер перед компилятором и снимает подписки. Провайдер не владеет сигналами процесса и не вызывает `process.exit` в dev/preview. Тяжёлые импорты располагаются внутри методов, а не в setup или верхнем уровне локального модуля.

`server.configure` — единственный источник настройки Elysia в dev и production. `createElysiaPlugin()` не принимает callback отдельным аргументом. В общем серверном контракте callback непрозрачен; конкретный плагин отвечает за его интерпретацию. Публичный тип Elysia callback остаётся в `@micro-chef/plugin-elysia`. Настройки другого runtime передаются его фабрике плагина; конфигурация сама по себе не переключает сервер.

`preset` и `plugins` исключаются из resolved config команд, не замораживают экземпляры плагинов и удаляются из явного standalone-конфига как build-only настройки. Формат `dist/server/index.js`, описанный далее, принадлежит Elysia; сторонний провайдер отвечает за свой формат поставки.

`createRsbuildPlugin()` не требует Registry или CLI overrides. Он сохраняет `api.extensions.apply` для выполнения contributors в handlers; вызов до завершения setup всех плагинов запрещён. Command options передаются при выполнении команды. Внутренний executor не раскрывается в пользовательских Rsbuild configure/contributor contexts.

## Команды

- `chef dev` — публичный HTTP/WebSocket сервер Elysia под Bun. Внутренний loopback-сервер соединяет Node middleware Rsbuild с Elysia; браузер использует только публичный порт. Rsbuild отвечает за watch и HMR. Публичный порт фиксирован.
- `chef build` — frontend assets и MF manifest остаются в `dist`; дополнительно создаётся `dist/server/index.js`.
- `chef preview` — импортирует готовый серверный результат; не собирает приложение и не создаёт Rsbuild. Явные `--host`/`--port` имеют приоритет.

Самостоятельный production-запуск:

```sh
bun --no-env-file dist/server/index.js
```

Переносится весь `dist`, включая frontend и `server`. Для проверенных JS-зависимостей исходники и node_modules не нужны. Нативные addons, динамические вычисляемые импорты и дополнительные файлы пользовательских плагинов не становятся автоматически переносимыми — их поставку нужно проверять отдельно. Поддерживаемый runtime — Bun, не Node.js. HTTPS можно завершать внешним reverse proxy; нативная настройка HTTPS Rsbuild не переносится на Elysia.

## Конфигурация при сборке и запуске

Серверная сборка сохраняет исполняемый конфиг с импортами и замыканиями; `Function.toString` не используется. TypeScript AST удаляет build-only секции `rsbuild`, `plugins`, `federation`, `preset` и их неиспользуемые зависимости из обычного объекта/`defineConfig`/factory с явными возвращаемыми объектами. Непрозрачная factory сохраняется целиком. Если после этого серверный граф всё ещё зависит от Rsbuild/Rspack, сборка завершается ошибкой: разместите build-only настройки в явном объекте конфига, отдельно от серверных обработчиков. Компилятор не должен попадать в production-сервер.

Factory повторно вычисляется при запуске. Контекст: `command: "start"` при самостоятельном запуске либо `"preview"`, `mode` из сборки, `root` — каталог переносимого результата. CLI preview также читает исходный конфиг для поиска проекта/команды. Серверные host/port берутся из runtime-конфига, затем применяются явные CLI overrides. Переменные окружения не встраиваются в серверный bundle. При `chef dev`/`build`/`preview` CLI загружает `.env`, `.env.local`, `.env.<mode>` и `.env.<mode>.local` из root проекта до импорта исходного конфига. Окружение процесса имеет высший приоритет; далее побеждают последние файлы списка. Значения доступны и при вычислении конфига, и в обработчиках запросов; preview использует env своего запуска, а не значения времени сборки. Его `--mode` выбирает env-файлы, но mode в контексте готовой серверной factory по-прежнему берётся из metadata сборки. Самостоятельный `bun --no-env-file dist/server/index.js` загрузчик CLI не вызывает: передавайте runtime env процессу при запуске. Файлы `.env` не копируются в `dist`. Секреты не следует записывать литералами в исходники.

При запуске через Turbo дополнительные server env из окружения процесса нужно явно разрешить в `turbo.json`; общий passthrough по-прежнему ограничен `PUBLIC_*`.

## Удалённые env

`chef.env.ts` — необязательный ранний загрузчик CLI, отдельный от ChefPlugin/setup. Default export имеет тип `EnvLoader`: `({ mode, command, root, signal }) => Promise<Record<string, string>>`. Типы `EnvLoader` и `EnvLoaderContext` экспортируются из `@micro-chef/cli`. Локальные env доступны уже при импорте загрузчика, поэтому URL и токен сервиса можно брать из `process.env`.

CLI вызывает загрузчик один раз на проектную команду до импорта `chef.config.ts`. Поиск всегда в root, независимо от `--config`. Возвращённые значения имеют приоритет выше окружения процесса и всех env-файлов. Они не проходят повторный dotenv-expand: доллар и пустые строки сохраняются буквально. Неверный результат отклоняется целиком; имена должны быть непустыми, без `=` и NUL, значения — строками без NUL. Значения и исходные ошибки загрузчика не выводятся даже с `--debug`, поскольку ответ сервиса или исключение могут содержать секреты. Сам пользовательский код отвечает за свои логи.

Передавайте `signal` в сетевой запрос для штатной отмены. Если загрузка завершилась после отмены, результат не применяется. Ошибка импорта, выполнения или валидации останавливает команду до конфига. После команды и cleanup CLI восстанавливает перекрытые значения; изменения, сделанные самой командой, сохраняются. Нет автоматического polling, кеша или retry.

Это действует для dev/build/preview, сторонних команд и проектной справки. Глобальные help/version не исполняют загрузчик. Preview заново получает env для своего mode; клиентские PUBLIC_* уже зафиксированы предшествующей сборкой. `chef.env.ts`, его код и ответ не встраиваются в production bundle; standalone-сервер по-прежнему получает окружение процесса при запуске.

## HTTP и ресурсы

Пользовательские маршруты имеют приоритет. Frontend по умолчанию обслуживается из корня. Верхнеуровневый `basePath`, например `"/nvbo/layout"`, задаёт префикс без обязательного завершающего слеша; он сохраняется в production metadata. Нативный override `rsbuild.configure` → `server.base` также учитывается. Статика ограничена списком публичных файлов сборки: `server/`, скрытые и добавленные после сборки файлы не публикуются. Отсутствующий JS/JSON возвращает 404; SPA fallback работает для HTML-навигации без расширения. Существующий пользовательский API 404 не подменяется HTML.

В production сохраняются статические headers и строковый CORS allowlist Rsbuild. Для расширенных политик CORS и нестандартной обработки запросов используйте Elysia-плагины через `server.configure`. Сквозной remote HMR и несколько сборщиков на одном публичном порту пока не заявляются.

CLI управляет сигналами dev/preview; самостоятельный server entrypoint обрабатывает SIGINT/SIGTERM. Cleanup закрывает Elysia, HMR-соединения, внутренний HTTP и компилятор. Windows x64 остаётся обязательной платформой, но фактическое подтверждение требует Windows CI.

## Backend-прокси

```ts
export default defineConfig({
  app: { scope: "admin", name: "host" },
  backends: [
    { from: "/api", to: process.env.BACKEND_URL ?? "http://localhost:8080" },
    { from: "/reports", to: "https://reports.example.com/v1" },
  ],
});
```

Прокси автоматически подключаются в dev, preview и standalone production. `/api/users?id=1` отправляется на `http://localhost:8080/users?id=1`, `/reports/export` — на `https://reports.example.com/v1/export`. Пустой массив по умолчанию ничего не проксирует.

`from` — абсолютный путь от корня origin, независимо от `basePath`, без query, fragment и шаблонов. Завершающий слеш нормализуется; одинаковые префиксы запрещены. `/api` совпадает с `/api` и `/api/users`, но не `/apiary`. При пересечении выбирается самый длинный префикс. При `to: "https://backend/v1"` запросы `/api` и `/api/` остаются различными: `/v1` и `/v1/`. `from: "/"` перехватывает все запросы, не обработанные пользовательскими маршрутами, включая frontend assets. `to` — абсолютный HTTP(S) URL с необязательным путём, без встроенных credentials, query или fragment.

Пользовательские маршруты `server.configure` имеют приоритет; прокси выполняются перед frontend fallback. Передаются метод, query, сырое тело, Authorization/Cookie, статус и потоковый ответ backend, включая исходные сжатые байты и Content-Encoding. Hop-by-hop заголовки удаляются, Host соответствует backend. Редиректы не выполняются сервером; Location, Set-Cookie Path/Domain и содержимое ответа не переписываются. Backend должен выдавать их с учётом публичного адреса приложения. Backend-404 не подменяется SPA HTML.

При недоступности backend возвращается 502, при превышении таймаута 30 секунд до начала ответа — 504. Таймаут ограничивает также потоковую передачу: после отправки заголовков длительный ответ прерывается. Адрес backend и содержимое запросов не выводятся в сообщениях ошибок. WebSocket через `backends` не поддерживается (501); локальный HMR обслуживается отдельно.

Production читает `backends` из исполняемой конфигурации при запуске. Например, `BACKEND_URL` можно задать при развёртывании без пересборки. В `chef preview` исходный конфиг также должен проходить CLI-валидацию. Для запуска через Turbo разрешите нужные переменные отдельно в `turbo.json`; общий passthrough остаётся ограничен `PUBLIC_*`.
