# Runtime-префикс стенда

Пользователь подтвердил один артефакт без пересборки и использование
`deploymentPath` во всех ручных API-клиентах. Генерацию OpenAPI не меняем.

## Контракт

- Новый браузерный пакет `@micro-chef/runtime` экспортирует
  `deploymentPath(path: string): string`. Вход — путь от корня стенда,
  например `/demo-layout/api/menu?limit=5`; результат при префиксе
  `/feature-42` — `/feature-42/demo-layout/api/menu?limit=5`.
- `basePath`, `backends.from` и root-relative entries остаются логическими
  путями внутри стенда. Префикс не выводится из pathname или имени приложения.
- `CHEF_DEPLOYMENT_PREFIX` читается при запуске dev/preview/standalone,
  а не при build. Пустое значение и `/` означают корень; trailing slash
  нормализуется. Невалидный префикс — ошибка до открытия порта.
- HTML содержит `<meta name="chef-deployment-prefix" content="">`.
  Сервер подставляет runtime-префикс и дополняет root-relative URL скриптов
  и link assets. Абсолютные и protocol-relative URL не изменяются.
  Ответ HTML не кешируется как immutable; сборка на диске не изменяется.
- Helper лениво читает и сохраняет контекст страницы. Любые копии пакета
  в remotes читают тот же meta-тег; MF shared не требуется. Отсутствие
  bootstrap или использование без document — явная ошибка.
- Runtime plugin MF дополняет root-relative entry перед регистрацией remote,
  до manifest fetch. Работает для вложенных remotes; абсолютные entry
  сохраняют прежнее значение. Чанки с assetPrefix=auto следуют entry.
- Внешний роутер выбирает окружение и снимает только deployment-префикс.
  Внутренние серверные пути, backend-прокси и пользовательские маршруты
  сохраняются. Серверу передаётся публичный префикс через env. Один процесс
  обслуживает один контекст; произвольные forwarding headers не доверяются.
- Dev HMR использует публичный префикс снаружи и прежний путь внутри.
- Helper не меняет fetch, WebSocket, роутер или абсолютные URL сторонних
  библиотек. Для ручных ссылок/API разработчик вызывает deploymentPath;
  basename роутера подключается в приложении.
- Запрещены относительные/внешние пути, backslash, управляющие символы и
  dot-segments, способные вывести запрос из окружения. Query/hash сохраняются.
  Вход helper не содержит deployment-префикс: он добавляется ровно один раз.

## Подходы

Выбран общий runtime и серверная подготовка HTML. Build-time env не подходит
для одного артефакта. Глобальная подмена fetch затрагивает сторонние запросы.
Meta bootstrap не требует inline JavaScript, nonce или дополнительного HTTP
запроса, работает с CSP и remotes без HTML.

## Границы

Core не зависит от браузерного runtime, Rsbuild или MF. Browser runtime не
импортирует серверные библиотеки. Общие операции с путями доступны внутренним
Chef-пакетам через отдельный subpath. Стандартный пресет подключает интеграцию.
Пользовательский HTML без Chef meta должен явно предоставить этот тег.
Статический хостинг может подготовить HTML тем же контрактом при выдаче;
автоматическая реализация относится к стандартному серверу Chef.

Внутренние `backend.to` остаются build-time: для переносимости используются
стабильные service DNS внутри namespace. Новые runtime overrides backend,
автоматический fallback на базовый стенд и несколько окружений в одной странице
не входят в задачу. OpenAPI-плагин остаётся опциональным и неизменным.

## Проверки

Unit: нормализация и границы URL, HTML rewriting, сохранение внешних assets.
Browser: один build host → layout → nested remote, remotes без HTML, запросы
через helper из обоих remote, root и два разных префикса, глубокая навигация,
CSP, чанки и отсутствие запросов вне текущего стенда. Проверить dev, preview,
standalone и упаковку нового runtime. Полный pnpm check, refinement и diff.
Windows подтверждается только Windows CI.
