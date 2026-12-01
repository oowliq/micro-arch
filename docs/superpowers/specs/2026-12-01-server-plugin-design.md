# Сервер как Chef-плагин

Пользователь выбрал выделение серверного контракта и устранение прямой зависимости Rsbuild от Elysia.

## Решение

Новый @micro-chef/server владеет framework-neutral контрактом ServerProvider, Node HTTP middleware-мостом DevelopmentBridge и extension point serverProviderPoint. Core не меняется. Провайдер предоставляет build, startDev и preview; тяжёлые импорты выполняются внутри этих методов. Ровно один провайдер выбирается перед выполнением серверной/сборочной команды; отсутствие и неоднозначность — явные ошибки.

createElysiaPlugin реализует ChefPlugin и регистрирует провайдер. Стандартный пресет включает Elysia. По уточнению пользователя выбор сервера определяется только составом плагинов: preset из chef.config.ts полностью заменяет стандартный набор, plugins дополняет его. serverPlugin удалён. preset/plugins — build-only настройки, не попадают в resolved config или standalone-проекцию. Подробности — 2026-12-01-preset-selection-design.md.

Rsbuild владеет компиляцией, нормализацией настроек и командами. Он передаёт серверному провайдеру нормализованный host/port, middleware-мост и метаданные frontend; серверный пакет не импортирует Rsbuild. Elysia владеет server.configure, HTTP, HMR-проксированием и форматом своего production-артефакта. Preview делегируется провайдеру и не загружает сборщик. По умолчанию сохраняется нынешнее поведение dev/build/preview/standalone и публичные типы Elysia.

В dev configure приходит из resolved server конфигурации команды; host/port приходят после всех overrides. В нейтральном ServerConfiguration callback имеет тип unknown, Elysia проверяет его на своей границе. createElysiaPlugin() не принимает отдельного callback, чтобы dev и production использовали один источник. В production конфиг по-прежнему вычисляется при старте. server.configure предназначен Elysia; сторонний сервер принимает свои параметры через фабрику своего Chef-плагина. CLI не определяет реализацию сервера по настройкам и не проверяет её по id: это ответственность состава плагинов. Preview получает AbortSignal и проверяет его после импорта до запуска артефакта.

## Рассмотренные варианты

- Переименование в server-elysia отражает текущую роль, но пользователь выбрал настоящий плагин.
- Контракт внутри plugin-rsbuild устраняет конкретный import, но привязывает любой сервер к сборочному пакету.
- Отдельный @micro-chef/server выбран исполнителем: общий контракт без Elysia/Rsbuild, без расширения Core HTTP-типами.

## Проверки и ограничения

Контракт: отсутствие/дубликаты, сторонний провайдер, порядок build/start/close, ошибки startup/build/cleanup, lazy setup/help, CLI overrides. Реальная Elysia: существующие integration/browser tests для HMR, MF, basePath, прокси, runtime env, переносимого standalone и строгих портов. Packaging включает шесть пакетов. Полный pnpm check, refinement и финальный diff обязательны. Windows подтверждается только Windows CI. Коммит и push не входят в запрос.
