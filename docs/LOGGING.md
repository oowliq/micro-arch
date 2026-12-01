# Единый вывод Micro Chef

Решение от 2026-12-01 по запросу пользователя.

- Rsbuild закреплён на 2.3.6, Module Federation — на 2.9.4.
- Логгер основан на Consola с собственным reporter. Контракт доступен через Core; CLI создаёт экземпляр, plugins используют context.logger.
- Метки статуса не локализуются: INFO, SUCCESS, WARN, ERROR, DEBUG. Текст сообщений остаётся русским.
- Формат строки: `INFO @scope/name › сообщение`. По умолчанию сохраняется первая заданная область (имя приложения), дочерние источники не удлиняют префикс. У корневого CLI область отсутствует; самостоятельный сервер использует `Elysia`. С `--debug` выводится полная цепочка `micro-chef / @scope/name / Rsbuild`. Многострочные сообщения имеют отступ; предупреждения и ошибки идут в stderr, обычные события — в stdout.
- Цвета включаются только для TTY, отключаются через NO_COLOR и в CI/pipe. В неинтерактивном выводе нет анимации и управляющих символов.
- Debug включается явно. Help и version остаются чистым выводом без служебного префикса.
- Rsbuild получает отдельный customLogger через официальный API. Адреса серверов и сводка файлов выводятся Micro Chef; глобальные console/stdout не перехватываются.
- Служебные сообщения, справка, схемы конфигурации и ошибки Micro Chef — на русском. Исходная диагностика компилятора, code frames, пути и сообщения сторонних плагинов не искажаются машинным переводом; выводятся под русскими заголовками.
- Сторонний код, который сам пишет напрямую в console/process.stdout, не становится автоматически клиентом логгера. Для Chef plugins требуется context.logger, для Rsbuild plugins — api.logger.

Проверки: уровни, потоки, многострочный вывод, отсутствие ANSI в pipe, debug, локализация CLI, successful/failed build и dev через интеграцию.

## Реализация

- `packages/core/src/logger.ts`: Logger/ChefLogger, Consola reporter, scope, stdout/stderr и цвет.
- `packages/cli/src/application/localization.ts`: русские заголовки справки и ошибки Commander.
- `packages/cli/src/configuration/validation.ts`: локальный русский error map Zod без глобального изменения библиотеки.
- `packages/plugin-rsbuild/src/logging.ts`: instance-local logger, шаблоны служебных сообщений, URL, сводка файлов и инфраструктурный console.

Формат diagnostics сохраняет строки исходника и указатели ошибок. logLevel применяется также к собственным сводкам. Проверено 50 unit/integration и 2 Chromium tests в составе pnpm check, плюс установка четырёх tarballs. Проверка Windows — через добавленный CI, локального подтверждения пока нет.
