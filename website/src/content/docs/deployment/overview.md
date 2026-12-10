---
title: Развёртывание приложения
description: Содержимое production build, запуск standalone и preview, граница build-time и runtime настроек.
sidebar:
  order: 1
---

Стандартная сборка Micro Chef содержит frontend и самостоятельный Bun-сервер. Для переноса приложения копируется весь output directory. Chef подготавливает этот артефакт, но не публикует образ, не создаёт ingress и не управляет оркестрацией окружений.

## Сборка и запуск

В проекте с доступной командой `chef`:

```sh
pnpm exec chef build
bun --no-env-file dist/server/index.js
```

Типичная структура результата:

```text
dist/
├── index.html
├── mf-manifest.json
├── static/
│   ├── js/
│   └── css/
└── server/
    ├── index.js
    └── assets-…/
```

Наличие manifest и точные пути frontend зависят от конфигурации federation и сборщика. `server/index.js` и закрытые сжатые assets принадлежат Elysia-провайдеру. Если задан другой `output.dir`, используйте его вместо `dist`.

Переносите каталог целиком. Сервер ищет frontend относительно собственного артефакта, поэтому расположение output можно менять. Только `server/index.js` без frontend недостаточен. Только статический frontend без сервера не выполняет runtime-подстановки и прокси.

Поддерживаемый runtime — Bun. Для проверенных JS-зависимостей не нужны исходники и `node_modules` в runtime-каталоге. Нативные addons, вычисляемые динамические импорты и дополнительные файлы собственных серверных модулей требуют отдельной проверки поставки.

## Что фиксируется при build

| Настройка                                             | Источник во время production-запуска |
| ----------------------------------------------------- | ------------------------------------ |
| Код frontend, `PUBLIC_*`                              | Собранные JS assets                  |
| Код `chef.server.ts` и `server.modules`               | Серверный bundle                     |
| `basePath`, backend URL, response headers, CSP        | Снимок build                         |
| `server.host/port`, `server.options`, logLevel        | Снимок build                         |
| `server.publicUrl`                                    | Контекст frontend-компиляции         |
| Карта `runtimeConfig`                                 | Имена полей и env из build           |
| Значения `runtimeConfig`                              | Env при запуске сервера              |
| `CHEF_APP_PREFIX`, `CHEF_DEPLOYMENT_PREFIX`           | Env при запуске сервера              |
| `NODE_ENV` для формата логов                          | Окружение процесса                   |
| Секреты, читаемые серверным кодом через `process.env` | Окружение процесса                   |

Трансформер может выбирать настройки по `target`; стандартное значение — `standalone`, альтернативный контекст передаётся `--target kubernetes`. Target сам по себе не генерирует ресурсы Kubernetes и не подменяет адреса backend. Чтобы использовать target, его должен учитывать ваш preset или transformer.

Самостоятельный сервер не загружает заново `chef.config.ts`, `chef.env.ts` и dotenv-файлы CLI. Команда с `--no-env-file` дополнительно исключает автоматическое чтение env-файлов Bun. Передавайте нужные env средством запуска. Произвольные `HOST`, `PORT` или `BACKEND_URL` не являются автоматическими runtime-overrides сохранённой конфигурации.

## Preview и standalone

```sh
pnpm exec chef preview --host 127.0.0.1 --port 8081
```

Preview импортирует готовый серверный артефакт, не создаёт Rsbuild и не выполняет сборку. При отсутствии артефакта команда предлагает сначала выполнить build. Явные `--host` и `--port` заменяют адрес запуска; иначе используется адрес, сохранённый при сборке.

При этом preview остаётся проектной CLI-командой: читает текущую конфигурацию, готовит env для выбранного `--mode`, выполняет обычный bootstrap. Эти действия не заменяют код и backend mappings из готового артефакта. `context.mode` серверного модуля остаётся mode сборки; `--mode` preview влияет на загрузку окружения CLI.

Для runtime-контейнера standalone обычно требует меньше исходного контекста: достаточно Bun и output. Для локальной проверки готового build удобен preview. Оба используют одинаковые HTTP, proxy и health реализации.

## Адреса и инфраструктура

По умолчанию сервер слушает `localhost:3000`. В контейнерном build явно задайте интерфейс, например `0.0.0.0`, и порт. Development имеет независимые `dev.host/port`; смена development-порта не меняет production-снимок.

TLS обычно завершается внешним reverse proxy. Нативная HTTPS-настройка Rsbuild не переносится автоматически на Elysia. Внешняя система должна маршрутизировать HTML, manifest, JS/CSS, public assets и WebSocket upgrade к одному приложению с согласованными префиксами.

Следующий шаг зависит от сценария:

- [Префиксы и адреса](../prefixes/) — сохранение или снятие mount ingress, feature-окружения и CDN.
- [Runtime config](../runtime-config/) — один build с разными публичными env.
- [Контейнеры](../containers/) — состав runtime-образа и запуск.
- [Health и остановка](../../server/health/) — probes и время завершения.
- [Логирование](../../operations/logging/) — NDJSON, stdout/stderr и request ID.

Отдельный [feature-прокси](../feature-proxy/) выбирает обычный стенд при 404
feature manifest, включая вложенные MFE.
