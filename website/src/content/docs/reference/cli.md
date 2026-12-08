---
title: Команды и параметры CLI
description: Полный справочник встроенных команд, глобальных флагов, help и exit codes.
sidebar:
  order: 4
---

В scripts приложения используется `chef`. В терминале локального проекта
удобно `pnpm exec chef`. Передача `--root` меняет каталог проекта без `cd`.

## Глобальные параметры

| Параметр           | Default                                   | Значение                                               |
| ------------------ | ----------------------------------------- | ------------------------------------------------------ |
| `--root <каталог>` | cwd                                       | Корень проекта                                         |
| `--config <файл>`  | `chef.config.ts`                          | Файл относительно root; root не меняется               |
| `--mode <имя>`     | `development` для dev, иначе `production` | Имя окружения                                          |
| `--target <имя>`   | `standalone`                              | Только `standalone` или `kubernetes`                   |
| `--debug`          | выключен                                  | Дополнительные детали ошибок и debug-логи              |
| `-h`, `--help`     | —                                         | Общая или командная справка                            |
| `-v`, `--version`  | —                                         | Версия CLI                                             |
| `--project`        | выключен                                  | Используется с `chef help` для загрузки команд проекта |

Глобальные options можно передавать вместе с командными. Повторный параметр
отклоняется, даже если его значения совпадают. Исключение — специально
повторяемый `--set` команды create.

## Справка

```sh
pnpm exec chef --help
pnpm exec chef --version
pnpm exec chef help
pnpm exec chef help --project
pnpm exec chef build --help
```

Первые три варианта не требуют проекта и не загружают его конфиг или сборщик.
`help --project` и `build --help` исполняют env, конфигурацию, трансформеры и
синхронный setup плагинов. Lazy handler команды не загружается. Поэтому
ошибка в конфиге может помешать проектной справке.

## build

```sh
pnpm exec chef build --mode production --target standalone
pnpm exec chef build --out-dir release --rsdoctor --proxy-remotes
```

| Option            | Тип     | Действие                                        |
| ----------------- | ------- | ----------------------------------------------- |
| `--out-dir`       | string  | Переопределяет корневой output                  |
| `--rsdoctor`      | boolean | Включает отчёт анализа сборки                   |
| `--proxy-remotes` | boolean | Сохраняет проксирование remote в сервере сборки |

Команда появляется из `chef:rsbuild` в стандартном пресете.
Успешная сборка завершается после клиента и сервера; она не публикует артефакты.

## dev

```sh
pnpm exec chef dev --host 127.0.0.1 --port 3100
```

Options — `--host` (string) и `--port` (number). Без них используется секция
`dev`, независимо от mode. Порт — целое число 1–65535. Занятый порт вызывает
ошибку. `--out-dir`, `--rsdoctor` и `--proxy-remotes` не являются options dev.

## preview

```sh
pnpm exec chef preview --out-dir release --host 127.0.0.1 --port 4100
```

Options — `--out-dir`, `--host`, `--port`. Команда запускает серверный артефакт
готовой сборки. При отсутствии артефакта сообщает ошибку, а не вызывает build.
Без явных host/port сервер использует адрес, сохранённый в артефакте.
Подробнее — [сборка и preview](../../guides/build-preview/).

## types

```sh
pnpm exec chef types
```

Команда регистрируется Federation-плагином. Получает типы remotes и генерирует
типы exposes; `federation: false` убирает эту возможность стандартного пресета.
У команды нет собственных options. `CHEF_TYPES_DISABLED` выключает
автоматическую интеграцию типов в dev/build, но не явную команду `types`.
Смотрите [сценарии получения типов](../../federation/types/).

## openapi

```sh
pnpm exec chef openapi
```

Доступна после подключения `createOpenApiPlugin(...)`.
Генерирует код для объявленных источников схем. Не запускает приложение
и не является частью core по умолчанию. [Настройка OpenAPI](../../plugins/openapi/).

## create

```sh
pnpm exec chef create catalog --repository https://gitlab.example.com/team/templates --template react-app --scope demo
```

| Option                | Значение                                                               |
| --------------------- | ---------------------------------------------------------------------- |
| `<каталог>`           | Обязательный новый каталог; существующий отклоняется                   |
| `--repository`        | URL GitLab-репозитория шаблонов                                        |
| `--template`          | Каталог шаблона в корне репозитория                                    |
| `--ref`               | Ветка, тег или SHA; default branch без флага                           |
| `--name`              | Имя приложения; default из manifest шаблона, иначе имя нового каталога |
| `--scope`             | Scope приложения                                                       |
| `--set ключ=значение` | Строковая переменная шаблона; можно повторять для разных ключей        |
| `--skip-install`      | Не выполнять pnpm install                                              |

Create поддерживает глобальные `--root`, `--debug`, help. Параметры `--config`,
`--mode`, `--target`, `--project` к нему не применяются и отклоняются.
Он не читает `.env` или `chef.env.ts` текущего проекта: `GL_TOKEN` и адрес
шаблонов передавайте в окружении процесса. [Полное руководство](../../guides/create/).

## Boolean и ошибки options

Для boolean options команд плагинов допустимы:

```sh
pnpm exec chef build --rsdoctor
pnpm exec chef build --rsdoctor true
pnpm exec chef build --rsdoctor false
pnpm exec chef build --no-rsdoctor
```

Парсер принимает именно `true`/`false`; `yes`, `0` и `1` для таких options
не являются boolean. Числа должны быть конечными, затем поле проходит
прикладную валидацию. Неизвестные options и лишние позиционные аргументы
проектных команд отклоняются.

## Коды завершения

| Код   | Ситуация                                                         |
| ----- | ---------------------------------------------------------------- |
| `0`   | Успех, справка или версия                                        |
| `1`   | Ошибка выполнения; также типовой код ошибки cleanup              |
| `2`   | Ошибка использования или конфигурации по умолчанию у `ChefError` |
| `130` | Обработанный SIGINT                                              |
| `143` | Обработанный SIGTERM                                             |

Плагины могут явно задавать код через `ChefError`. Поведение принудительного
завершения задаёт ОС. [Сигналы и cleanup](../../concepts/lifecycle/).
