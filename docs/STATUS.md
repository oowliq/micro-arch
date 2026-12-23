# Состояние Micro Chef

## Параметры приложений — 2026-12-23

- [@micro-chef/app-params](../packages/app-params/README.md) читает YAML
  из `_front` через GitLab с `GL_TOKEN`. Общие параметры и параметры проекта
  объединяются с настройками режима независимо.
- На macOS arm64 прошли 7 тестов с подменой fetch, сборка, lint, проверки
  типов пакета и workspace. Проверен вызов из распакованного tarball
  с локальным yaml. Для чистой офлайн-установки не хватило архива yaml
  в кеше. Реальный GitLab, полный `pnpm check` и Windows CI не проверены.

## Каталог шаблонов для chef create — 2026-12-23

- [Генератор](CREATE.md) принимает `--templates-path`, `CHEF_TEMPLATES_PATH`
  и встроенный `defaultTemplatesPath`. По умолчанию остаётся корень.
  Для подпапки CLI передаёт GitLab параметр `path` вместе с необязательным `sha`.
- На macOS arm64 прошли сборка CLI, проверки типов CLI и workspace, lint
  изменённого кода, 11 unit-тестов и 2 интеграционных теста без HTTP.
  Собранный CLI с подменой fetch проверен на архивах с префиксом и без него,
  включая приоритет флага, сброс пути и отклонение небезопасных путей.
- Песочница блокирует запуск локального HTTP-сервера. Тесты с сервером,
  реальный GitLab, полный `pnpm check` и Windows CI не подтверждены.

## Файл robots.txt — 2026-12-16

- Добавлен опциональный [`@micro-chef/plugin-robots-txt`](../website/src/content/docs/guides/build-preview.md#файл-robotstxt).
  При `chef build` плагин выпускает `robots.txt` с правилами `User-agent: *`
  и `Disallow: /`. Файл входит в список публичной статики сервера.
- Проверены `--out-dir`, раздача под `basePath` в preview и standalone,
  приоритет правил плагина над копией из `public` и сохранение исходника в dev.
- На macOS arm64 прошёл `pnpm check` (57/57 задач, 48 из кеша,
  191 интеграционный тест, 57 браузерных тестов и 17 архивов).
  Пакет не опубликован. Windows и Linux CI не запускались.

## Доступ к точке входа и типам в standalone — 2026-12-16

- Добавлен опциональный `@micro-chef/server-entry-point`. Через новый метод
  `excludeAssets(command)` он исключает из раздачи корневые `index.html`,
  `@mf-types.d.ts` и `@mf-types.zip`, пока `CHEF_ENABLE_ENTRY_POINT` не равен
  `true` или `1`. Dev и preview сохраняют прежнее поведение.
  [Подключение и ограничения](SERVER.md#доступ-к-точке-входа-и-типам).
- На одной сборке проверены смена флага при перезапуске, GET и HEAD,
  `basePath`, SPA fallback, кодированные пути, манифест и вложенный HTML.
  На macOS arm64 прошёл `pnpm check` (55/55 задач, 33 из кеша,
  189 интеграционных и 57 браузерных тестов, 16 архивов).
  Пакет не опубликован. Windows и Linux CI не запускались.

## Публичные пути remote в preview — 2026-12-16

- После `build --proxy-remotes` preview проксирует весь путь объявленного
  remote по HTTP и WebSocket. Ограничения на имя пути и расширение сняты.
  Обработчики, backends и файлы host сохраняют приоритет, SPA fallback
  не перехватывает запросы remote. Как и в dev, по умолчанию передаются
  Cookie, Authorization и ответный Set-Cookie. Явное `serverProxy.credentials: false`
  отключает передачу сессии. На одном артефакте с `serverProxy: {}` проверена
  передача сессии в preview и её фильтрация в standalone.
  [Контракт](SERVER.md#прокси-ресурсов-микрофронтов-в-сборке).
- Воспроизведены 404 для GET настроек, POST событий и POST вне `/api`.
  Проверки охватывают границы путей, корневой manifest, query, тело,
  OPTIONS, HTML, WebSocket, credentials и конфликты маршрутов.
  Чтобы применить исправление, пересоберите host с обновлённым
  `@micro-chef/plugin-elysia`.
- При аудите обычных backends и dev не найдено фильтров по имени API.
  Feature-прокси отдельно полагается на имя `mf-manifest.json` для выбора
  стенда. Локально подтверждено, что `custom.json` не проходит через
  feature gateway. Условия автообнаружения вложенных remote и совместимости
  со старым локальным host не менялись.
- На macOS arm64 прошёл `pnpm check` (52/52 задачи, 15 из кеша,
  188 интеграционных и 57 браузерных тестов, 15 архивов).
  На внешнем стенде и в Windows/Linux CI проверка не проводилась.

## Запуск Storybook под Bun — 2026-12-15

- Команды `chef storybook` и `chef storybook-build` используют `process.execPath`
  и запускают отдельный процесс Bun с `--no-env-file`. Плагин больше не
  требует установленный Node.js.
- В отдельном проекте с архивом плагина проверены dev и статическая сборка
  через standalone pnpm 12.25.1 с Bun 1.4.5 без `node` в `PATH`. Проверка
  в `.storybook/main.ts` подтвердила Bun, Chromium отрисовал историю.
  Проверено завершение дочернего процесса при принудительной остановке CLI.
  Если нет доступного менеджера пакетов и данных о нём в окружении,
  Storybook 11 не может определить менеджер. Используйте `pnpm exec chef storybook`.
- На macOS arm64 прошёл `pnpm check` (52/52 задачи, 188 интеграционных
  и 57 браузерных тестов, 15 архивов). Проверены HMR, Federation, HTTP и
  WebSocket с cookies через Elysia. Windows и Linux CI не запускались.

## Автоматическое подключение Storybook — 2026-12-15

- [Плагин Storybook](../website/src/content/docs/plugins/storybook.md)
  добавляет пресет после `.storybook/main.ts` в dev и статической сборке.
  Настройки задаются в `createStorybookPlugin`. Проверены обычный конфиг,
  пользовательский `rsbuildFinal` и старое явное подключение `chefRsbuild`.
  Используется внутренний API Storybook 11.0.5 с `storybook-react-rsbuild` 4.0.1.
- Убран вызов `process.send`, который завершался с `write EPIPE` на Windows.
  Chef проверяет готовность по HTTP через `/iframe.html`, адрес виден при
  `--debug`. Storybook отслеживает завершение родительского процесса через stdin.
- В отдельном проекте с установленным архивом без ручного хука проверены
  `tsc --noEmit`, статическая сборка, `staticDirs` и отрисовка истории
  в Chromium с Rsbuild 2.3.0 и 2.3.6. При явном хуке и разных версиях
  Rsbuild воспроизводится `TS2322`. В репозитории сохранена версия 2.3.6.
- На macOS arm64 прошёл `pnpm check` (52/52 задачи, 188 интеграционных
  и 57 браузерных тестов, 15 архивов). Проверено завершение Node при
  принудительной остановке Chef. Windows и Linux CI не запускались.

## Трассировка выполнения — 2026-12-15

- [`--debug`](../website/src/content/docs/operations/logging.md#трассировка-команды)
  показывает порядок и длительность этапов, источники трансформеров, пути
  изменённых полей, владельцев хуков и расширений, причины пропусков.
  Снимки конфигурации создаются только для трассировки трансформеров.
  Проектные ошибки содержат этап, команду, режим и цель даже без флага.
- Хуки и `rsbuild.configure` выводят публичный текст `ChefError` или общую
  диагностику без исходной причины. `onCommandError` получает исходное
  исключение упавшего хука. Проверены текст и JSON, изменения на месте,
  скрытие значений и ключей словарей, пропуски и очистка после ошибки.
  Отдельно проверена подмена адресов API и remote через `overrideUrls`.
- На macOS arm64 прошёл `pnpm check` (52/52 задачи, 3 из кеша), включая
  188 интеграционных и 56 браузерных тестов, сайт и проверку 15 архивов.
  Windows и Linux CI не запускались.

## Метаданные микрофронтенда — 2026-12-15

- `chef build` и `chef dev` создают [`__chef/meta.json`](../website/src/content/docs/guides/build-preview.md#метаданные-микрофронтенда)
  с публичным именем, версией приложения, хешем коммита, ближайшим доступным
  тегом, режимом и целью сборки. Preview и standalone раздают снимок под
  `basePath`. Для уже развёрнутого приложения потребуется новая сборка.
- Проверены выбор тега, отсутствие Git, тегов и версии, `--out-dir`,
  конфликт с `public/__chef/meta.json` и перенос готовой сборки без исходников.
  Корневой `chef-meta.json` остаётся доступен для файлов приложения.
  На macOS arm64 прошёл `pnpm check` (52/52 задачи, 21 из кеша), включая
  182 интеграционных и 56 браузерных тестов и проверку 15 архивов.
  Windows и Linux CI не запускались.

## Необязательный entry у remotes — 2026-12-15

- В объекте `federation.remotes[]` обязательно только `name`. Если после
  трансформеров нет `entry`, Federation использует путь `/scope-name/mf-manifest.json`,
  как для строки. [Контракт](../website/src/content/docs/federation/overview.md).
- Проверены сборка с подменой и без неё, запросы dev-прокси через `devOrigin`,
  сохранение `serverProxy.credentials`, загрузка типов через `typesOrigin`
  и типы из архивов. На macOS arm64 прошёл `pnpm check` (52/52 задачи,
  33 из кеша). Windows и Linux CI не запускались.

## Подмена адресов из окружения — 2026-12-15

- [`@micro-chef/transformer-override-url`](../website/src/content/docs/reference/transformers.md#подмена-адресов-из-окружения)
  экспортирует `overrideUrls` для явного подключения через `configTransformers`.
  Для `attributes.name: "catalog-api"` непустая `CHEF_OVERRIDE_URL_CATALOG_API`
  заменяет `to` бэкенда или `entry` remote. Стандартный пресет не менялся.
- Проверены запросы к API и манифесту в dev с подменой и без неё, адреса в
  серверной сборке и MF-манифесте, получение схемы OpenAPI из установленного пакета.
  На macOS arm64 прошёл `pnpm check` (52/52 задачи, 42 из кеша, 180 интеграционных
  и 56 браузерных тестов, 15 архивов). Windows и Linux CI не запускались.
- При установке workspace pnpm сообщил `ERR_PNPM_IGNORED_BUILDS` для
  `esbuild@0.28.2`. Установка с фиксированным lockfile прошла с
  `--offline --ignore-scripts --config.strict-dep-builds=false`.
  Настройки разрешений проекта не менялись.

## Storybook через Elysia — 2026-12-15

- Опциональный [плагин Storybook](../website/src/content/docs/plugins/storybook.md)
  добавляет `chef storybook` и `chef storybook-build`. CLI и Elysia работают
  в Bun, Storybook 11.0.5 с `storybook-react-rsbuild` 4.0.1 и Rsbuild 2.3.6
  запускается отдельным процессом Bun. Параметр `federation` по умолчанию выключен.
- Chromium проверил локальный Fast Refresh с сохранением состояния, в том числе
  с production remote и общим React. Проверены HTTP и WebSocket с HttpOnly-cookie,
  серверный маршрут под `basePath`, прокси manifest и чанков, Sass, Tailwind,
  алиас, `PUBLIC_*`, `runtimeConfig`, отклонение чужого Origin и сборка статики.
- На macOS arm64 прошли установка с фиксированным lockfile и `pnpm check`
  (49/49 задач, 33 из кеша, 179 интеграционных и 56 браузерных тестов,
  проверка 14 архивов). Windows и Linux CI не запускались.
- Сквозной HMR удалённого приложения и внешняя авторизация на стенде не проверялись.
  Статический каталог `storybook-static` не содержит dev-прокси. Пакеты не опубликованы.

## Формат логов chef types — 2026-12-15

- Этап CSS восстанавливает исходное значение `NODE_ENV` перед диагностикой
  компилятора и в `finally`. При пустой или отсутствующей переменной
  сообщения CSS и MF остаются текстовыми. При явном `production` сохраняется JSON.
- Проверены успешная генерация, ошибка Sass и запуск `chef types --exclude openapi`
  с получением типов локального remote. На macOS arm64 прошёл `pnpm check`
  (46/46 задач, 35 из кеша), включая 178 интеграционных и 54 браузерных теста.
  Windows/Linux CI не запускались.

## Общая команда генерации типов — 2026-12-15

- [`chef types`](../website/src/content/docs/reference/cli.md#types) доступна
  независимо от Federation. CLI последовательно запускает `env`, `openapi`,
  `css` и `mf` через подключённые плагины. Один `--exclude` принимает список
  через запятую. Неизвестные и пустые элементы отклоняются до генерации.
- Для env и OpenAPI нужно явное подключение. OpenAPI обновляет также
  клиенты и моки. Для CSS Modules используется отдельная компиляция стилей
  без `rsbuild.configure`, записи бандла или очистки каталога сборки.
  Для нестандартных настроек стилей доступен `--exclude css`.
  Команда не запускает общую проверку TypeScript.
- Проверены исключения, число обращений к OpenAPI, генерация CSS/SCSS/Sass,
  сохранение ручных деклараций и сборка типов exposes с импортом SCSS.
  Вручную проверены внешний `--root`, исключение каталога вывода со
  спецсимволами и отказ при ссылке на месте CSS-декларации.
- На macOS arm64 прошёл `pnpm check` (46/46 задач, 13 из кеша), включая
  173 интеграционных и 54 браузерных теста, проверку 13 архивов и сайта
  документации. Windows/Linux CI не запускались.

## Типы переменных окружения и изображений — 2026-12-15

- Добавлен [`@micro-chef/plugin-env-types`](../website/src/content/docs/guides/environment.md#типы-переменных-окружения).
  Плагин подключается явно через `createEnvTypesPlugin()`. Перед dev/build
  он создаёт `src/variables.d.ts` из ключей `.env.example` и добавляет
  ссылку в `src/env.d.ts` с сохранением ручных правок. Без примера
  подключаются только клиентские типы. Существующий `src/variables.d.ts`
  и ссылки на него сохраняются.
- Для `NodeJS.ProcessEnv` объявляются все ключи, для `ImportMetaEnv`
  только `PUBLIC_*`. Значения в декларации не попадают. Проверены
  совместимость с более узкими ручными типами, типами Bun и Rsbuild,
  запуск dev и сборка из установленных архивов.
- [`@micro-chef/cli/client`](../website/src/content/docs/guides/environment.md#импорт-изображений)
  объявляет строковые импорты для 17 расширений изображений. Работает
  самостоятельно и подключается плагином при генерации, если в
  `src/env.d.ts` нет ручных типов изображений или ссылок на типы
  Rsbuild/Vite. Проверены сборка с PNG и SVG и строгая проверка типов
  с Bun и без него.
- На macOS arm64 прошли `pnpm install --offline --frozen-lockfile` и
  `pnpm check` (46/46 задач, 36 из кеша), включая 14 тестов плагина,
  170 интеграционных и 54 браузерных теста, проверку 13 архивов
  и сайта документации. Windows/Linux CI не запускались.

## Установка архивов без автоустановки peer-зависимостей — 2026-12-15

- `@micro-chef/plugin-elysia` устанавливает `@sinclair/typebox`, `file-type`
  и `openapi-types` для Elysia. `@micro-chef/plugin-rsbuild` устанавливает
  `@types/node` для Rsdoctor и `eslint` для цепочки React Scan.
  Версии взяты из действующего lock-файла.
- `pnpm verify:package` устанавливает 12 архивов в отдельный проект
  с `autoInstallPeers: false` и `strictPeerDependencies: true`. До исправления
  pnpm сообщал о пяти отсутствующих пакетах. После исправления установка,
  сборка и проверка типов потребителя прошли.
- Отдельно проверены установка CLI в приложение с React 19 и запуск
  `chef --version`. Версии `react` и `react-dom` задаёт приложение.
  В пустом проекте без них строгая установка по-прежнему завершается
  ошибкой из-за peer-зависимостей React Scan.
- На macOS arm64 прошли `pnpm install --frozen-lockfile --offline` и
  `pnpm check` (43/43 задачи, 14 из кеша), включая 169 интеграционных
  и 54 браузерных теста. Windows/Linux CI не запускались.

## Публичные файлы в preview — 2026-12-15

- После `build --proxy-remotes` preview поддерживает GET/HEAD по исходным
  путям файлов с расширением под каталогом объявленного root-relative remote.
  Используется ресурсный прокси без credentials после локальных обработчиков,
  backends и файлов host. В standalone этот маршрут не добавляется.
  [Контракт](SERVER.md#прокси-ресурсов-микрофронтов-в-сборке).
- При поиске локальной статики preview и standalone учитывают повторные
  слеши так же, как dev. Преобразование путей API не менялось.
- До исправления воспроизведены 404 локального файла и скрипта remote.
  Chromium проверяет исполнение скрипта в dev и preview. Проверены приоритет
  локальных файлов, сохранение 404 бэкенда и фильтрация credentials.
  Временный проект подтвердил выбор адресов API по mode во время build.
- Локально на macOS arm64 прошёл `pnpm check` (43/43 задачи, 27 из кеша),
  включая 169 интеграционных и 54 браузерных теста. Реальный стенд и
  Windows/Linux CI не проверялись.

## Точка входа для Kubernetes — 2026-12-14

- Фабрика `createKubernetesEntryPointPlugin()` вынесена из CLI в отдельный
  пакет `@micro-chef/plugin-kubernetes-entry-point`. Плагин подключается явно.
  После успешного `build --mode prod --target kubernetes` удаляет корневой
  `index.html`, если глобальный атрибут `save-k8s-prod-entry-point` не равен
  строке `"true"`. [Подключение](CONFIGURATION.md#точка-входа-для-kubernetes).
- Пять интеграционных сценариев проверяют условия удаления, `--out-dir`,
  сохранность вложенного HTML и MF-манифеста. В отдельном локальном запуске
  проверены отключённый плагин, исключение из трансформера и ответы сервера
  после удаления (404 для страницы, 200 для манифеста).
- Unit-тесты покрывают пропуск preview, неудачную сборку, отсутствие HTML
  и отказ при каталоге вместо файла. Проверены типы и работа плагина из
  установленного архива в режимах smoke и prod.
- `pnpm check` прошёл на macOS arm64, **43/43 задачи** (33 из кеша),
  **449 unit**, **168 integration**, **54 Chromium**, сайт и 12 архивов пакетов.
  Windows/Linux CI и развёртывание в Kubernetes не проверялись.

## Глобальные атрибуты конфигурации — 2026-12-14

- В корне конфига и пресета доступен необязательный `attributes` со строковыми
  значениями. Словарь заменяется целиком и независим от атрибутов приложения,
  remotes и бэкендов. [Примеры](CONFIGURATION.md#атрибуты-фронтов-и-бэкендов).
- Проверены наследование и очистка, валидация, трансформеры, заморозка и чтение
  из команды плагина. В отдельной сборке проверены доступ из `rsbuild.configure`
  и отсутствие тестового значения в файлах сборки и логах.
- Локальный `pnpm check` прошёл на macOS arm64, **40/40 задач** (30 из кеша),
  **445 unit**, **163 integration**, **54 Chromium**, сайт и 11 архивов пакетов.
  Windows/Linux CI не запускались.

## Архитектурный аудит — 2026-12-14

- До очистки output проверяются конфиг, объявленные серверные входы и
  копируемые каталоги public. Провайдер получает список файлов текущей сборки.
  Проверены пересечения со ссылками, сохранность исходников, две сборки
  без очистки, выдача типов Federation через preview и сторонний провайдер.
  Обход транзитивных импортов в проверку исходников не входит.
  [Контракт сборки](SERVER.md#серверный-chef-плагин).
- Параметры runtime-плагинов проверяются как JSON до клонирования и после
  каждого трансформера. Для ошибок загрузки конфига, setup и contributors
  скрыты исходные причины. Проверены текстовый и JSON-вывод с debug и без
  него. Публичный текст ChefError по-прежнему задаёт автор плагина.
- Правила имён контейнеров, путей remote и маркировки HTML собраны в
  `@micro-chef/runtime/internal`. Проверены вложенные пути и десять сценариев
  Chromium для Federation, runtime-плагинов и feature-прокси.
- При замене корня Elysia после других setup Chef предупреждает о потере
  настроек. Сброс установленного прокси или resolver прерывает запуск.
  Проверены очистка при ошибке до listen и ожидание асинхронного завершения
  прокси. У dev-провайдера используется объект параметров. Совместимый
  позиционный вызов `startDevelopment` сохранён.
- В Rsbuild отдельно настраиваются HMR, проверки компилятора и входные
  данные провайдера. Разбор маршрута feature-прокси отделён от выбора
  источника и пересылки ответа. Правила fallback и лимиты сохранены.
- Доступ к внутренним API Elysia и Federation изолирован в адаптерах.
  Проверено сохранение CSP вместе с пользовательскими заголовками после
  `app.use()`. При недоступном для проверки итоговом `shared` Chef сообщает
  о несовместимости. Регистрация серверного прокси или resolver в `routes`
  теперь прерывает запуск с подсказкой использовать `setup`.
- Общие флаги CLI описаны один раз для парсера, справки и резервирования.
  Базовые резервы Core сохранены. Пакеты Rsbuild и Federation экспортируют
  идентификаторы плагинов. Общие правила адресов dev/server объединены,
  лимиты и таймауты заданы рядом с операциями, которые они ограничивают.
  Проверка повторов CLI учитывает, когда значение параметра похоже на флаг.
- Циклов в графе импортов исполняемого кода 149 исходных файлов и между
  11 пакетами не обнаружено. Выполнены упрощение и ревью изменений.
  Полный `pnpm check` прошёл без кеша, **40/40 задач**, **445 unit**,
  **163 integration**, **54 Chromium**, проверены сайт и 11 архивов пакетов.
  Локально macOS arm64, Bun 1.4.5. Windows/Linux CI и реальный кластер
  Kubernetes не проверялись. Пакеты не опубликованы.

## TanStack Router — 2026-12-14

- Добавлен отдельный `@micro-chef/plugin-tanstack-router` с фабрикой
  `createTanStackRouterPlugin()`. Подключается явно в plugins приложения/пресета,
  активируется в build/dev по прямой зависимости `@tanstack/react-router`.
- Bundler plugin поставляется внутри пакета; генерация и code splitting ленивые.
  Поддержаны tsr.config.json, приоритет опций фабрики и пути от root приложения.
  Стандартный пресет, Core и ChefConfig не изменены.
- Проверены build с `--root`, отдельные чанки компонентов, генерация новых
  маршрутов в dev, отключение splitting, JavaScript-дерево и ленивый help.
  Выполнены code-simplifier, финальный craftsmanship-проход и ревью diff.
- `pnpm check`: **40/40 задач** (33 из кеша), **427 unit**, **150 integration**,
  **54 Chromium**, установка одиннадцати tarballs и проверка сайта.
  Tarball smoke собирает приложение с роутером и проверяет публичные типы
  плагина. Локально macOS arm64, Bun 1.4.5; Windows/Linux CI не запускались.
  Пакеты не опубликованы.
  [Подключение](../website/src/content/docs/plugins/tanstack-router.md).

## Новый remote в старом локальном host — 2026-12-14

- `appUrl` учитывает старый dev-прокси при loopback origin страницы и строковом
  `__MAIN_MFE_BASE_PATH`, если нет Chef deployment meta/bootstrap. Автоматический
  API-адрес remote с другого origin становится локальным: префикс host + mount
  remote. Origin страницы переносится целиком, включая стандартный порт.
- Явный `server.publicUrl`, ресурсы, уже локальные адреса, новый Chef host и
  нелокальные страницы сохраняют прежнее поведение. Runtime не читает cookies;
  существующий прокси host должен передавать их upstream. Для применения нужно
  обновить Chef/runtime и пересобрать remote. Старый host менять не требуется.
- Регрессии воспроизведены до исправления: unit URL resolution и Chromium с
  native MF host, Chef-built remote и настоящими HTTP/WS запросами с HttpOnly
  cookie. Fixture эмулирует контракт старого host, а не запускает старый CLI.
  Проверены отсутствие legacy-переменной, Chef meta/bootstrap, HTTP/HTTPS,
  IPv4/IPv6 loopback, query/fragment и недопустимые префиксы.
- Выполнены отдельный code-simplifier, craftsmanship-проход и независимое ревью.
  Замечание о сохранении порта upstream закрыто регрессией RED→GREEN;
  описание старого и нового host разделено в документации.
- Финальный `pnpm check` после исправления порта: **37/37 задач** (11 из кеша),
  **416 unit**, **146 integration**, **54 Chromium**, десять tarballs и сайт.
  Локально macOS arm64, Bun 1.4.5. Внешний стенд и настоящий старый CLI не
  проверены; Windows/Linux CI не запускались. Изменения не опубликованы.
  [Контракт](DEPLOYMENT.md#новый-remote-в-старом-локальном-host).

## Tailwind CSS 3 — 2026-12-14

- Добавлен отдельный opt-in `@micro-chef/plugin-tailwind` с фабрикой
  `createTailwindPlugin()`, зависимостями Tailwind CSS 3 и PostCSS 8.
  Пакет подключается в `plugins` приложения или Chef-пресета.
- Contributor активен в build/dev при наличии `tailwind.config.*` в root
  приложения. Форматы: js/cjs/mjs/ts/cts/mts в порядке приоритета Tailwind 3.
  Без конфига настройки не меняются; help/preview не исполняют Tailwind-конфиг.
  Существующие PostCSS-конфиги и цепочки настроек сохраняются.
- Core, ChefConfig и стандартный пресет не расширены. Добавлены сборка пакета
  в граф проверок, tarball smoke и руководство по подключению.
- Выполнены code-simplifier, финальный craftsmanship-проход и ревью diff.
  `pnpm check`: **37/37 задач** (27 из кеша), **413 unit**, **146 integration**,
  **53 Chromium**, десять tarballs и сайт. Проверены генерация классов и
  `@apply` в build/dev, TS-конфиг, сосуществование с PostCSS-плагинами,
  ошибка компиляции и ленивый help. Tarball smoke собирает CSS без установки
  Tailwind/PostCSS в приложение. macOS arm64, Bun 1.4.5;
  Windows/Linux CI не запускались. Пакеты не опубликованы.
  [Подключение](../website/src/content/docs/guides/react-styles.md#tailwind-css-3).

## Feature backend по Kubernetes DNS — 2026-12-11

- Корневой модуль `@micro-chef/server-feature-proxy` автоматически включает
  выбор backend при `target: kubernetes` и непустом deployment prefix.
  Пресет и трансформер не требуют новых настроек; обычные `backends[].to`
  остаются в build metadata. `ServerContext.target` передаётся в dev/production.
- Суффикс добавляется к Service name перед namespace. DNS-контекст берётся из
  search Pod; поддерживаются короткие имена текущего namespace и формы `.svc`.
  Внешние FQDN/IP, абсолютные короткие DNS-имена и уже feature-адреса сохраняются.
- До отправки HTTP/WS выполняется A/AAAA-проверка. Только отсутствие записей
  выбирает обычный backend; DNS/HTTP/сетевые ошибки не повторяют API-запрос.
  Одновременные пробы объединяются, завершённый выбор не кешируется Chef;
  изменения видны без restart с учётом DNS TTL инфраструктуры/runtime.
- Сохранены streaming, Cookie/Authorization/HTTP Set-Cookie и приоритет local
  routes. DNS и WS handshake учитывают deadline; disconnect/stop освобождают
  ожидания. Механизм действует на backends того сервера, где подключён модуль.
- Проверены настоящий локальный DNS (NXDOMAIN → A, SERVFAIL, cancel), IPv6,
  потоковый POST без replay, WS credentials/deadline, preset в dev/production.
  Выполнены code-simplifier, craftsmanship, независимое ревью; оба замечания
  ревью закрыты через RED→GREEN (абсолютные DNS-имена и общий WS deadline).
- Финальный `pnpm check`: **34/34 задачи** (20 из кеша), **404 unit**,
  **143 integration**, **53 Chromium**, девять tarballs и сайт.
  macOS arm64, Bun 1.4.5. Реальный Kubernetes и Windows/Linux CI не проверены;
  изменения не опубликованы. [Контракт и ограничения](FEATURE-PROXY.md).

## Повторный выбор feature без restart — 2026-12-11

- Gateway заново проверяет feature при каждом GET/HEAD обычного manifest;
  fallback только по 404. Появившийся feature виден при новой загрузке страницы.
- Для auto publicPath ресурсы привязаны к URL с feature/default. Старые страницы
  сохраняют источник JS/CSS/API; такие пути работают на любой реплике и не
  переключаются по 404. Legacy server-only сохраняет прежний контракт.
- Сохранены auth redirects, HTTP/WS credentials, root/scoped cookies и logout;
  cookie подпути отображается на обычный и выбранный путь gateway.
- Regression red→green: default → feature без restart, обратный переход,
  старые URLs на другой реплике, malformed selectors и cookie deletion.
  Chromium проверяет две одновременно открытые страницы и отложенные JS/CSS/API.
- Выполнены code-simplifier, craftsmanship, независимое ревью и final diff.
  `pnpm check`: **34/34 задачи** (24 из кеша), **388 unit**, **141 integration**,
  **53 Chromium**, девять tarballs и сайт. macOS arm64, Bun 1.4.5.
  Внешний стенд недоступен; Windows/Linux CI не запускались. Исправление не
  опубликовано. [Контракт](FEATURE-PROXY.md).

## Авторизация feature-прокси — 2026-12-10

- Authorization/Cookie передаются feature/default upstream для manifest,
  ресурсов, API и подключения WebSocket. HTTP Set-Cookie возвращаются отдельно,
  scoped Path и внутренние auth redirects переводятся на внешний gateway;
  security/expiry/extension attributes и logout сохраняются.
- Удалён общий кеш тел/заголовков manifest: каждый запрос проходит авторизацию
  со своими credentials. Реестр хранит только выбранный источник.
- Login до первого успешного manifest продолжает исходный challenge без
  повторной пробы. Краткоживущая служебная HttpOnly routing-cookie переносима
  между репликами, не содержит credentials и не отправляется upstream.
  Недоверенная подсказка ограничена проверенными origin/deployment/mount и
  двумя разрешёнными источниками; upstream авторизует каждую операцию.
- Проверены два пользователя, HTTP/WS credentials, несколько Set-Cookie,
  login/logout, nonce, смена реплики и изоляция родительского/дочернего mount.
  Выполнены code-simplifier, craftsmanship-проход и независимое ревью.
- Финальный `pnpm check`: **34/34 задачи** (24 из кеша), **385 unit**,
  **141 integration**, **52 Chromium**, девять tarballs и сайт.
  Локально macOS arm64, Bun 1.4.5; внешний стенд и Windows/Linux CI не запускались.
  HTTP cookies поддерживаются; Set-Cookie из WebSocket handshake остаётся
  ограничением общего WS-транспорта. [Контракт](FEATURE-PROXY.md).

## Вложенные МФЕ через точку входа — 2026-12-10

- В `@micro-chef/server-feature-proxy` добавлен экспорт `/runtime` для
  federation.runtimePlugins. Обе части подключаются в пресете точки входа
  через import.meta.resolve; пакет — обычная dependency пресета.
- Runtime регистрирует глобальный плагин для будущих дочерних MF runtime,
  направляет same-origin manifests и snapshot dependencies через служебный
  путь точки входа. На дочках пакет не требуется; проверена MF 2.9.4.
- Gateway делает HTTP-запрос на feature, только при 404 manifest — на обычный
  стенд. Выбор независим по МФЕ, ресурсы/API/WS закреплены за источником.
  Ingress достаточно маршрута для подпутей точки входа, catch-all не нужен.
  Base64url mount не содержит encoded slash или upstream-origin.
- Сохранён старый серверный режим, лимиты, отмена, credentials policy и
  неактивность без deployment. Code-simplifier выделил работу с исходным
  локальным Request и validators; выполнено независимое ревью и финальный diff.
- Регрессия сначала воспроизвела 404 дочернего manifest при обычном ingress.
  Chromium проверяет entry → feature A → default B → feature C без плагина
  в дочках, preload, CSS/async chunks/API и отсутствие прямых запросов браузера
  к дочкам. Отдельно проверены пустой префикс и `/`, HTTP/WS и ошибки upstream.
- `pnpm check`: **34/34 задачи** (18 из кеша), **376 unit**, **141 integration**,
  **51 Chromium**, девять tarballs и сайт. Проверен новый runtime export в
  декларациях упакованного пакета. Локально macOS arm64, Bun 1.4.5;
  внешний стенд, старые версии MF и Windows/Linux CI отдельно не запускались.
  [Подключение и ограничения](FEATURE-PROXY.md).

## Серверный feature-прокси — 2026-12-10

- Отдельный opt-in `@micro-chef/server-feature-proxy` подключается только через
  server.modules и включается при CHEF_DEPLOYMENT_PREFIX не пустом и не `/`.
- По последнему уточнению пользователя удалены все options и origin env.
  Штатный feature handler сначала обслуживает manifest; только при 404 модуль
  запрашивает тот же внешний origin с удалённым начальным deployment-префиксом.
  Ingress может уже снять D; внешний origin восстанавливается из URL и
  доверенных X-Forwarded-Host/Proto. Mount определяется из пути manifest.
- Вложенные MFE выбираются независимо, источник/manifest фиксируются до
  остановки процесса. Неизвестные assets/API остаются штатному серверу.
  HTTP/WS транспорт общий, credentials fallback выключены.
- Выполнены code-simplifier, craftsmanship-проход и независимое ревью.
  Регрессии воспроизвели потерю native Bun params, зависший локальный
  handler/stream и захват всего D корневым manifest; исправления проверены.
  Сохранены исходный Request/метод, отмена ожидания/чтения и локальные пути.
- Финальный `pnpm check`: **34/34 задачи** (8 из кеша), **364 unit**,
  **141 integration/compatibility**, **50 Chromium**, девять tarballs и сайт.
  Chromium проверяет standalone host → feature A → default B → feature C,
  CSS/async chunks/API без options и дополнительных origin env. HTTP/WS,
  shutdown, strip ingress, conditional headers, compressed manifests и
  изоляция origin проверены отдельно. Финальный diff проверен.
  Локально macOS arm64, Bun 1.4.5; внешний стенд и Windows/Linux CI не запускались.
  [Контракт и ограничения](FEATURE-PROXY.md).

## Runtime-плагины Federation — 2026-12-10

- Добавлено `federation.runtimePlugins`: строки модулей и пары `[путь, options]`,
  default `[]`. CLI валидирует формат, backend сохраняет нативный тип MF.
- Относительные/абсолютные файлы и установленные npm-пакеты разрешаются от root
  приложения без исполнения при конфигурации. Ошибка содержит индекс поля.
  Это обходит файловое разрешение runtimePlugins в MF 2.9.4 для npm-имён.
- Пользовательские плагины идут после встроенных deployment/development-sharing.
  Пресеты заменяют список целиком; `[]` очищает пользовательский список,
  `federation: false` сбрасывает секцию. Core и `rsbuild.configure` не расширялись.
- Регрессии проверяют валидацию, наследование, неизменность исходных options,
  разрешение файлов/пакетов без исполнения. Chromium проверяет реальное
  выполнение строковых плагинов и пар с options, порядок и сохранение встроенных
  плагинов в dev и build/preview, включая запуск через `--root` из другого cwd.
- Выполнены отдельный code-simplifier, craftsmanship-проход и просмотр diff.
  `pnpm check` прошёл: **31/31 задача** (18 из кеша), **335 unit**,
  **141 integration/compatibility**, **49 Chromium**, восемь tarballs и сайт.
  Локально macOS arm64, Bun 1.4.5; Windows/Linux CI и внешний стенд не запускались.
  [Контракт](CONFIGURATION.md#runtime-плагины-federation).

## Текущее состояние

MVP реализован; девять пакетов `@micro-chef/*` ещё не опубликованы.
CLI build/dev/preview работает на Bun, Rsbuild и MF. Конфигурация:
`chef.config.ts`, окружение: `chef.env.ts`, сервер: `chef.server.ts`.
Встроены create из GitLab-шаблонов, OpenAPI/Kubb, генерация типов MF,
Sass/CSS Modules, runtime-конфиг, префиксы размещения, HTTP/WS-прокси,
health checks, завершение запросов и структурированные логи.

Актуальные контракты: [README](../README.md), [REFACTOR](REFACTOR.md),
[конфигурация](CONFIGURATION.md), [сервер](SERVER.md),
[размещение](DEPLOYMENT.md), [runtime config](RUNTIME-CONFIG.md),
[логи](LOGGING.md), [create](CREATE.md).
Полная [история этапов и аудитов](STATUS-HISTORY.md) сохранена отдельно.
Исходный MVP-дизайн исторический; уточнения перечислены в REFACTOR и
в начале [дизайна](superpowers/specs/2026-12-01-micro-chef-design.md).

## Ленивое обнаружение вложенных dev remotes — 2026-12-09

- Dev читает `remotes` запрошенного MF-манифеста и до ответа регистрирует
  публичные HTTP/WS-прокси вложенных root-relative зависимостей. Новых
  настроек нет; обхода графа при старте и фоновых fetch нет. Origin и
  credentials API наследуются от родительского прокси.
- Регистрация атомарна, повторы/циклы идемпотентны; локальное приложение,
  явные handlers/backends и весь mount объявленного remote сохраняют
  приоритет. Конфликт upstream/credentials обнаруженного mount — 502.
- Известные вложенные манифесты внутри служебных прокси другого dev-сервера
  тоже наблюдаются; переход assets → server сохраняет смешанные цепочки.
  JSON/JS не переписываются. Manifest ограничен 2 MiB, декодируется при
  сжатии и отдаётся с no-store; остальные ресурсы/API остаются потоковыми.
- Реестр принадлежит server, маршрутизация — Elysia; Rsbuild передаёт имя
  локального приложения. Core, build/preview/production не меняются.
- Регрессия сначала воспроизвела 404 API вложенного B после manifest A.
  Проверены HTTP/WS, credentials, локальные overrides, конкурентные запросы,
  циклы, атомарность конфликтов, gzip/Brotli/zstd, некорректный JSON/размер.
  Chromium проверяет реальные цепочки host → A → B → C → D, CSS/async chunks/API.
- Выполнен отдельный code-simplifier: таблицы маршрутов обновляются только
  при добавлении прокси, поиск конфликтующих mounts использует Map. Независимое ревью выявило
  пропуск вложенного служебного manifest и перекрытие явного mount;
  оба замечания воспроизведены и исправлены с регрессиями.
- Финальный `pnpm check` прошёл: **31/31 задача** (12 из кеша), **331 unit**,
  **141 integration/compatibility**, **47 Chromium**, упаковка восьми пакетов
  и сайт документации. Смешанная цепочка с двумя вложенными dev-серверами
  проверена в Chromium. Финальный craftsmanship-проход и diff завершены.
  Локально macOS arm64, Bun 1.4.5; Windows/Linux CI и внешний стенд
  не запускались. Абсолютные URL, version-only и зависимости
  вне манифеста автоматически не перехватываются; смена upstream/удаление
  обнаруженного маршрута требуют перезапуска dev.
  [Контракт](superpowers/specs/2026-12-09-lazy-remote-discovery-design.md).

## Прежние имена контейнеров MF — 2026-12-09

- По решению пользователя MF постоянно использует прежнюю схему
  `@my-team/my-app` → `my_team_my_app`: начальный `@` удаляется, `/` и все
  дефисы заменяются на `_`. Цифровой scope получает начальный `_` для JS.
  Hex-имена `chef_…` удалены, нового флага и runtime-патчей нет.
- Единый resolver проверяет коллизии приложения и объявленных remotes;
  build/dev и скачивание типов используют одинаковые имена. Генератор
  expose-типов использует ту же нормализацию. Scoped-импорты и URL сохранены.
- Chromium-регрессия воспроизвела `RUNTIME-011` до исправления. После него
  прошли build и dev-прокси с native MF host/remote со старыми именами:
  взаимные импорты, оба порядка загрузки и однократное выполнение remote.
  Старые артефакты в тесте собираются один раз и далее не меняются.
- Прошли целевые unit-тесты имён, диагностика коллизий в build/dev/types,
  сборка цифрового scope, существующие integration-тесты типов и typecheck.
  Выполнен code-simplifier: resolver принимает только необходимые данные;
  убрано небезопасное приведение типа в тестовом маршрутизаторе.
- Полный `pnpm check` прошёл: **31/31 задача** (18 из кеша), **320 unit**,
  **140 integration/compatibility**, **44 Chromium**, упаковка и документация.
  Финальный craftsmanship-проход и независимое ревью завершены без
  блокирующих замечаний; diff проверен. Локально macOS arm64, Bun 1.4.5;
  внешний стенд и Windows/Linux CI не проверялись. Native MF fixtures
  воспроизводят прежнюю схему имён на MF 2.9.4, не содержат старый CLI.
- Для применения пересоберите Chef-приложения с прежними `chef_…`-артефактами;
  старые host/remotes пересобирать не требуется.
  [Миграция](DEPLOYMENT.md#имена-контейнеров-module-federation),
  [контракт](superpowers/specs/2026-12-09-legacy-container-names-design.md).

## Корневой стенд без Chef meta — 2026-12-09

- `deploymentPath` использует корень `/`, если нет meta `chef-deployment-prefix`,
  его `content` или `document`. Пустое значение и `/` также означают корень.
  Явно заданный некорректный префикс остаётся ошибкой. Контекст, включая fallback,
  сохраняется на время жизни страницы и общий для отдельных копий runtime.
- Это устраняет ошибку Federation при загрузке новых remotes в старом host
  без Chef meta на корневом стенде. Runtime входит в bundle: для применения
  требуется пересборка соответствующих приложений с обновлённым Chef.
- Unit и Chromium воспроизвели исходную ошибку до исправления. После него
  прошли 10 runtime unit-тестов, сборка восьми пакетов и 5 Chromium-проверок:
  вложенные remotes, preview, standalone, dev, proxy, отсутствие/пустой meta,
  неизменность контекста и валидация некорректного префикса.
- Выполнены отдельный code-simplifier и финальный craftsmanship-проход:
  убрана ветка исключения, проверки успешных браузерных сценариев объединены.
  Финальный diff проверен. Полный `pnpm check` прошёл: **31/31 задача**
  (14 из кеша), **317 unit**, **138 integration/compatibility**, **43 Chromium**,
  упаковка и сайт документации. Локально macOS arm64; Windows/Linux CI
  и внешний стенд не проверялись.

## Legacy MFE base path равен deployment-префиксу — 2026-12-09

- `window.__MAIN_MFE_BASE_PATH` теперь содержит только `CHEF_DEPLOYMENT_PREFIX`
  (D, либо `/` для корня). A и B исключены: старый remote добавляет свой mount,
  поэтому полный путь host приводил к запросам `/demo-shell/demo-layout/...`.
- При сборке атрибут bootstrap равен `/`; Elysia подставляет D при запуске.
  URL самого bootstrap сохраняет mount host D+A+B. `appUrl`, Chef meta и
  `deploymentPath` сохраняют свой контракт.
- До исправления unit-регрессия воспроизвела лишний A, а Chromium — 404
  legacy-запроса к API remote. После исправления прошли 7 deployment unit
  и 9 целевых integration/Chromium проверок, включая dev, preview, standalone,
  proxy, native base, CSP и CDN. Сборка восьми пакетов прошла.
- Выполнены отдельный code-simplifier и финальный craftsmanship-проход:
  удалена склейка host-префиксов, новые зависимости и абстракции не нужны.
  Финальный diff проверен. Полный `pnpm check` прошёл: **31/31 задача**
  (16 из кеша), **317 unit**, **138 integration/compatibility**, **43 Chromium**,
  **8 tarballs** и сайт документации. Локально macOS arm64;
  Windows/Linux CI не запускался. На внешнем стенде исправление не проверялось.
- Для применения обновите Chef, пересоберите и разверните host; старый remote
  пересобирать не требуется. [Контракт](DEPLOYMENT.md#совместимость-со-старым-micro-arch).

## React Refresh с production remote — 2026-12-09

- Development dev использует MF `loaded-first`, чтобы production remote
  не подменял локальные shared-зависимости до запуска приложения. Это сохраняет
  development React DOM и обновление вложенных компонентов через Fast Refresh.
- Dev-only runtime hook загружает remote-поставщиков для shared без локального
  provider (`import: false`) по запросу. Состав shared, singleton и требования
  версий сохраняются; build и production mode используют `version-first`.
- Добавлены Chromium-регрессии: локальный dev-host с production remote,
  сохранение состояния обоих компонентов и документа, один React, отдельная
  shared-зависимость с `import: false`. Обе проверки прошли. Во временном
  окружении те же проверки прошли на React 18.3.1 без изменения зависимостей
  репозитория; прежняя стратегия воспроизвела несовместимый React при запуске.
- Выполнены отдельный code-simplifier, финальный craftsmanship-проход и ревью
  diff. Полный `pnpm check` прошёл: **31/31 задача** (18 из кеша), **317 unit**,
  **138 integration/compatibility**, **43 Chromium**, **8 tarballs** и сайт.
  Финальная сборка дополнительно прошла обе Chromium-проверки на React 18.3.1.
  Локально macOS arm64; Windows/Linux CI не запускался.
  Контракт: [development](../website/src/content/docs/guides/development.md#react-refresh-и-production-remotes).

## Манифест assets — 2026-12-08

- Встроен `rspack-manifest-plugin` 5.2.2 со стандартными настройками:
  dev/build создают `manifest.json` независимо от включения Federation.
  `mf-manifest.json` сохраняется отдельно; preview раздаёт готовый манифест.
- Зависимость принадлежит `@micro-chef/plugin-rsbuild` и загружается лениво
  вместе с остальными плагинами backend. Новых полей ChefConfig нет.
- Проверены JS/CSS с хешами, dev-манифест под basePath, раздача в preview
  и сборка с `federation: false`. До подключения плагина build-проверка
  воспроизвела отсутствие `manifest.json`.
- Выполнены отдельный code-simplifier, финальный craftsmanship-проход и
  проверка diff. Полный `pnpm check` прошёл: **31/31 задача** (18 из кеша),
  **317 unit**, **138 integration/compatibility**, **41 Chromium**,
  **8 tarballs** и сайт документации. Локально macOS arm64;
  Windows/Linux CI не запускался.
- Контракт: [манифест assets](../website/src/content/docs/guides/build-preview.md#манифест-assets).

## Совместимость с __MAIN_MFE_BASE_PATH — 2026-12-08

- Историческая реализация выставляла `window.__MAIN_MFE_BASE_PATH` как D+A+B
  до запуска приложения. Исправление 2026-12-09 выше заменило значение на D
  (либо `/`); перечисленные ниже проверки относятся к первоначальной версии.
  `deploymentPath` не читает legacy-переменную.
- Синхронный внешний bootstrap читает атрибут собственного тега; Elysia
  добавляет runtime-префиксы при подготовке HTML. CSP не ослабляется,
  build-time env не встраиваются; bootstrap остаётся same-origin при CDN.
- Проверены раннее чтение host/remote, корень, native base, D+A+B, вложенная
  страница, dev/preview/standalone, proxy, CDN и строгая CSP. Регрессии сначала
  подтвердили отсутствие global и подстановки полного пути host.
- Выполнены отдельный code-simplifier, финальный craftsmanship-проход и
  независимое ревью; блокирующих замечаний нет. Проверки output выбирают
  бандл приложения по ожидаемому пути, а не первый script (теперь bootstrap).
- Полный прогон выявил гонку `astro build`/`astro sync` при записи общего
  data-store; docs typecheck теперь зависит от build. После исправления
  полный `pnpm check` прошёл: **31/31 задача**, **317 unit**,
  **138 integration/compatibility**, **41 Chromium**, **8 tarballs** и сайт.
  Финальный прогон использовал 26 кешированных задач; перед ним выполнен
  прогон без кеша, выявивший два устаревших предположения о порядке script.
- Локально macOS arm64, Bun 1.4.5, pnpm 12.25.1, Node 26.13.0.
  Windows/Linux CI не запускался. Контракт: [DEPLOYMENT](DEPLOYMENT.md#совместимость-со-старым-micro-arch),
  [план](superpowers/plans/2026-12-08-main-mfe-base-path.md).

## Сайт документации на Starlight — 2026-12-08

- Добавлен приватный workspace `website/`: Astro 7.4.14, Starlight 0.43.2,
  русская локаль, локальный поиск Pagefind и стандартная адаптивная тема.
- 40 страниц руководства и отдельная 404: установка, create, dev/build/preview,
  env, React/Sass, конфигурация/пресеты/transformers, Federation и типы,
  сервер/HTTP/WS/CSP/health, deployment/runtime config, логи, жизненный цикл,
  plugin API, команды/hooks/extensions/ServerProvider и OpenAPI.
- Контракты сверены с исходниками и тестами; исправлены прежние неточности
  CONFIGURATION/CREATE/README. Runtime-код Micro Chef не изменялся.
- Добавлены `docs:dev`, `docs:build`, `docs:preview`, `docs:check`. Сайт включён
  в общий typecheck/check и CI. Статический результат — `website/dist`.
- Проверка сайта сопоставляет Markdown с HTML, обходит внутренние ссылки и
  якоря, проверяет русский и технический поисковые запросы, мобильное меню,
  отсутствие горизонтального overflow на странице конфигурации и JS/HTTP ошибок.
  Desktop/mobile screenshots просмотрены. Выполнены отдельное упрощение
  проверочного скрипта и финальное ревью diff.
- Полный `TURBO_FORCE=true pnpm check`: **31/31 задача без кеша**, **316 unit**,
  **138 integration/compatibility**, **39 Chromium**, **8 tarballs** и сайт.
  После последних редакторских правок и уточнения поискового smoke отдельно
  повторены docs build/check, typecheck, lint, format и whitespace-проверка.
- Локально macOS arm64; Windows/Linux CI в этой сессии не запускался.
  Сайт требует Node ≥22.23.4. Версии существующих зависимостей сохранены;
  lockfile дополнен графом Astro/Starlight и связанными peer snapshots.
  Native build watcher отключён в пользу платформенных prebuilt-пакетов.
- Публичный домен не задан: sitemap пропускается до настройки Astro `site`.
  Сайт не опубликован. В build сохраняется служебное предупреждение об
  отсутствии необязательной коллекции пользовательских i18n-переопределений;
  встроенный русский интерфейс и поисковый индекс проверены.

## Исправление контрактов сборки и CLI — 2026-12-08

- `ServerProvider.reservedOutputPaths` объявляет принадлежащие серверу пути.
  Elysia резервирует `server`; каталог задаётся одной константой для provider,
  build, preview, compressed assets и static allowlist. Core не меняется.
- Rsbuild проверяет конечные assets перед записью, включая файлы нативных
  плагинов. Пути должны оставаться внутри output и не пересекаться с
  резервами provider; учитываются symlink, родительские пути и регистр.
  Служебные каталоги `.git`, `.hg`, `.svn`, `node_modules` не могут служить
  output. Настраиваемые вложенные пути JS/CSS сохранены.
- CLI проверяет форму входа и значения без командных overrides,
  регистрирует команды, разбирает options и
  один раз разрешает итоговый конфиг с overrides. Корректный `--out-dir`
  заменяет неподходящее значение проекта. Параметры сторонних команд
  по-прежнему не меняют встроенные настройки.
- Удалена недостижимая ветка preview в Rsbuild backend; preview использует
  provider без создания компилятора. История STATUS вынесена в соседний архив.

Новые integration-регрессии сначала воспроизвели дефектные сценарии.
При отдельном проходе code-simplifier объединены проверки вложенности путей,
а путь артефакта Elysia вынесен в общую константу. Финальное ревью добавило
проверки изменения output при инициализации compiler и неоднозначных имён
Windows. Сохранена ранняя валидация полей без CLI overrides перед setup.
Финальные format/lint/build/typecheck, integration, Chromium и tarballs прошли;
результаты приведены ниже. Самостоятельное финальное ревью diff выполнено.
План: [output-contract-cleanup](superpowers/plans/2026-12-08-output-contract-cleanup.md).

## Недавние изменения

- Dev и production имеют независимые адреса: `dev.host/port` и
  `server.host/port`, каждый по умолчанию localhost:3000.
- `server.modules` наследуется parent → child → app; локальный
  `chef.server.ts` подключается последним. Все setup идут перед routes.
- React Scan включается только в development dev через `CHEF_REACT_SCAN=1`.
- Sass и генерация `.d.ts` CSS Modules поставляются стандартным backend.
- `chef create` выполняется до загрузки окружения и конфига текущего проекта.

Подробные результаты этих этапов сохранены в истории; новые записи должны
описывать актуальные изменения, проверки и открытые задачи, без накопления
повторяющихся сводок и описаний заменённых API.

## Проверки и платформы

`TURBO_FORCE=true pnpm check` после всех исправлений: **28/28 задач без кеша**,
**316 unit**, **138 integration/compatibility**, **39 Chromium**, **8 tarballs**.
Шесть новых integration-сценариев и две unit-проверки дополняют прежний набор;
проверены обычные вложенные assets в preview и сторонний provider.
Локальные ссылки документации и сохранность всей истории STATUS проверены.
Локально: macOS arm64, Bun 1.4.5, pnpm 12.25.1, TypeScript 7.0.2.
Rsbuild 2.3.6 и MF 2.9.4 закреплены; зависимости в этой работе не обновлялись.
Сохраняются lint info и предупреждение tsdown о TypeScript 7.0.

Windows x64 — обязательная цель. CI настроен на Linux/macOS/Windows,
но текущие изменения не проверялись на Windows/Linux CI. Принудительное
завершение процесса не гарантирует cleanup; POSIX signal tests на Windows
пропускаются. Для локальных тестов использован TMPDIR `/private/tmp`.

## Открытые вопросы и ограничения

- Из аудита остаются общая проверка Host/Origin внешнего dev-сервера и
  обновление транзитивного ws. В текущую работу по архитектурным контрактам
  и очистке они не включены. Подробности и advisory — в истории аудита.
- Elysia.wrap остаётся изолированной зависимостью от внутреннего upstream API.
  Замена требует сохранения поведения literal routes, ранних ответов и HMR;
  существующие integration/compatibility-тесты остаются обязательными.
- Прокси не переписывает Location/Cookie Path/Domain. Сквозной remote HMR
  не гарантируется. SSR, деплой и оркестрация нескольких проектов не входят в MVP.
- Закрытый GitLab и WASM fallback локально не проверены. Пакеты не опубликованы.

Начинать следующую сессию с AGENTS, README, STATUS и REFACTOR. Не повторять
первоначальное проектирование, не публиковать пакеты автоматически.
