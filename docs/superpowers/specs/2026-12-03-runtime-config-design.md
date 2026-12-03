# Публичная runtime-конфигурация

> Способ доставки и browser API заменены [встроенным runtime-конфигом](2026-12-03-embedded-runtime-config-design.md). Ниже — предыдущий JSON-контракт.

Пользователь согласовал ConfigMap → env → сервер Chef → JSON → фронт без
пересборки образа и без собственного HTML remote. Значения обновляются после
rollout серверов и новой загрузки страницы. Реализация продолжает согласованный
подход; приведённые ниже детали API выбраны при реализации.

## Подходы

Выбран JSON endpoint и env при старте: работает для самостоятельных remotes.
HTML bootstrap требует участия хоста. Монтирование файла ConfigMap с наблюдением
за изменениями добавляет отдельный lifecycle и в эту задачу не входит.

## Контракт

- `runtimeConfig: { apiUrl: "APP_API_URL" }` в chef.config.ts — явная карта
  публичных полей на имена env. Только строки, все перечисленные env обязательны;
  пустая строка допустима. Отсутствие поля отключает endpoint, `{}` публикует `{}`.
- Build сохраняет только карту, не читает её значения. Сервер читает env один
  раз при старте dev/preview/standalone. Отсутствующие env — ошибка до listen.
- Endpoint `<basePath>/chef-runtime.json`, GET/HEAD/OPTIONS, `Cache-Control: no-store`.
  Применяются CSP и разрешённые origins сборочного сервера. Это публичные данные.
- `loadRuntimeConfig(url?: string | URL)` из @micro-chef/runtime возвращает
  Promise неизменяемого словаря строк. Без аргумента адрес определяется от
  publicPath собственного Rspack runtime, включая proxy/deployment prefix.
  Загрузка не обращается к HTML, meta или deploymentPath.
- Успешный результат и текущий запрос кешируются по URL в копии runtime.
  После ошибки можно повторить вызов. HTTP/JSON/shape ошибки явные, без тела ответа.
- CDN с отдельным API, общий singleton runtime и среда вне сборщика используют
  явный URL. Для автоматического адреса runtime не включается в federation.shared.
  Внешний origin требует CORS и разрешения CSP connect-src.
- Endpoint учитывает эквивалентность trailing slash при loose routing Elysia.
  Prefix всего пользовательского экземпляра Elysia отклоняется при runtimeConfig:
  он смещает служебный URL. Для API используется app.group, для приложения basePath.
- PUBLIC_* сохраняют build-time семантику. Использовать для runtime отдельные
  имена env; весь process.env никогда не публикуется. Core не меняется.

## Проверки

Конфигурация и композиция пресетов; обязательные env, пустые строки и утечки;
повторные/параллельные загрузки и ошибки; одна сборка с разными env в preview
и перенесённом standalone; браузерные host и вложенные remotes без HTML,
префиксы, dev/prod proxy, cross-origin и явный URL; полный pnpm check.
Windows остаётся неподтверждённой до Windows CI.
