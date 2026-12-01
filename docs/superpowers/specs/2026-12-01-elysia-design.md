# Elysia в Micro Chef

Согласовано в чате: конфигурация только через chef.config.ts; server.configure расширяет Elysia; dev и production обслуживает Elysia; build выпускает серверный entrypoint. Пользовательский server.ts не нужен. Последующее согласованное расширение добавляет декларативные HTTP-прокси `backends`: [контракт](2026-12-01-backends-design.md). Пользовательские API по-прежнему задаются через `server.configure`.

## Реализация

Общий серверный контракт принадлежит @micro-chef/server. @micro-chef/plugin-elysia реализует ChefPlugin и регистрирует ServerProvider, владеет Elysia lifecycle, типом server.configure, production runtime и упаковкой. Core независим от HTTP/backend. Rsbuild остаётся владельцем компиляции и MF2, использует общий контракт без зависимости от Elysia. Стандартный пресет включает createElysiaPlugin(); пользовательский preset полностью заменяет набор, plugins дополняет его; детали — в 2026-12-01-server-plugin-design.md.

Dev: нативный Elysia под Bun, внутренний node:http на loopback с middleware Rsbuild и подключённым WebSocket. HTTP/HMR проходят через публичный порт Elysia. Это мост между Node HTTP middleware и Web Request/Response; внутренний порт динамический, публичный — строгий. Пользовательские маршруты имеют приоритет перед fallback фронта.

Production: dist сохраняет frontend assets; dist/server/index.js содержит сервер и собранный модуль конфигурации с его импортами/замыканиями. Сервер раздаёт только список публичных файлов, зафиксированный до серверной сборки; server/ и произвольные файлы не публикуются. Конфигурация повторно вычисляется при запуске с command=start, mode сборки и root каталога поставки. Build-only callbacks не вызываются. AST-проекция удаляет rsbuild/plugins/federation и их неиспользуемые импорты/локальные bindings из явных конфигурационных объектов. Непрозрачные factories сохраняются целиком; оставшийся импорт компилятора приводит к ошибке сборки, а не неработающему результату. env не встраивается. Native/node зависимости пользователя могут требовать отдельной поставки; компилятор Rsbuild/Rspack не должен требоваться при старте стандартного результата.

Preview импортирует готовый серверный entrypoint, применяет явные host/port overrides и не создаёт Rsbuild. Прямой запуск: bun --no-env-file dist/server/index.js. CLI владеет сигналами в preview; самостоятельный entrypoint — своими сигналами.

server.configure(app, context) допускает sync/async, возврат расширенного Elysia или void. Контекст: command, mode, logger. Функция регистрирует маршруты/плагины; listen/stop принадлежат Chef.

## Проверки

Конфиг/валидация; API и frontend dev/preview; runtime env и замыкания после переноса dist без исходников/node_modules; HMR в браузере; MF host/remote; отсутствие HTTP-доступа к серверному коду; отсутствующие assets 404; строгий порт; cleanup после ошибки/сигналов; pnpm check и tarballs. Windows требует CI, macOS его не заменяет.

## Рассмотренные варианты

Пользователь отверг отдельный server.ts: единственный вход — общий конфиг. Сериализация configure.toString отвергнута: теряет импорты и замыкания. Прямое подключение Connect к Elysia невозможно без адаптации HTTP API; выбран внутренний dev-мост. Production мост не содержит.
