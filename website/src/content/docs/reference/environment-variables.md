---
title: Переменные окружения
description: Все встроенные Chef-переменные, момент чтения и области действия.
sidebar:
  order: 5
---

## Встроенные переменные

| Переменная                  | Когда читается                       | Назначение                                                                                                   |
| --------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `PUBLIC_*`                  | Dev/build                            | Явно публичные значения, встраиваемые в клиентский код                                                       |
| `CHEF_TYPES_DISABLED`       | Dev/build                            | `1` или `true` без учёта регистра выключает автоматические MF-типы                                           |
| `CHEF_REACT_SCAN`           | Dev                                  | Ровно `1` включает Scan при эффективном режиме сборщика `development`, включая custom mode вроде `staging`   |
| `CHEF_APP_PREFIX`           | Dev и старт production-сервера       | Внешний префикс конкретного приложения                                                                       |
| `CHEF_DEPLOYMENT_PREFIX`    | Dev и старт production-сервера       | Внешний префикс всего стенда                                                                                 |
| `CHEF_TEMPLATES_PATH`       | Create                               | Каталог шаблонов в репозитории, если не передан `--templates-path`                                           |
| `CHEF_TEMPLATES_REPOSITORY` | Create                               | Репозиторий шаблонов, если не передан `--repository`                                                         |
| `GL_TOKEN`                  | Create                               | Токен GitLab API; не передаётся дочерней установке                                                           |
| `NODE_ENV`                  | Каждое событие логгера               | Ровно `production` выбирает JSON-логи; значения из `.env`/`chef.env.ts` тоже влияют на последующие сообщения |
| `NO_COLOR`                  | Логгер                               | Отключает цветной вывод                                                                                      |
| `CI`                        | Интерактивность create и инструменты | Отключает диалог create при truthy значении                                                                  |

`CHEF_APP_PREFIX` и `CHEF_DEPLOYMENT_PREFIX` не изменяют адрес прослушивания.
Не существует общего автоматического маппинга любого `CHEF_*` на одноимённое
поле конфига. Например, адрес задаётся `dev/server.host/port` или CLI options.

Для `runtimeConfig` имена env задаёт само приложение. Они не обязаны начинаться
с `PUBLIC_`, но после публикации через runtimeConfig их значения всё равно
доступны браузеру. [Схема runtimeConfig](../../deployment/runtime-config/).

## Переносимый способ для проектных команд

В `.env.development.local`:

```dotenv
CHEF_REACT_SCAN=1
PUBLIC_RELEASE_LABEL=local
```

После изменения перезапустите Chef. Для standalone production `.env`-загрузка
CLI не выполняется: env передаёт среда запуска. Не рассчитывайте, что сервер
повторно выполнит `chef.env.ts` из исходного проекта.

## Передача через оболочку

POSIX shell:

```sh
CHEF_TYPES_DISABLED=1 pnpm exec chef dev
```

PowerShell:

```powershell
$env:CHEF_TYPES_DISABLED = "1"
pnpm exec chef dev
Remove-Item Env:CHEF_TYPES_DISABLED
```

cmd:

```bat
set CHEF_TYPES_DISABLED=1
pnpm exec chef dev
set CHEF_TYPES_DISABLED=
```

Не копируйте POSIX-присваивание в общие package scripts: оно не переносимо
на Windows. Для scripts используйте env-файл или отдельный JS/TS launcher.

## Публичные и секретные данные

| Данные                             | Подходящий механизм                                  |
| ---------------------------------- | ---------------------------------------------------- |
| Публичный номер версии             | `PUBLIC_*` при build                                 |
| Публичный API URL стенда           | `runtimeConfig` при запуске                          |
| GitLab token генератора            | `GL_TOKEN` в окружении процесса create               |
| Серверный секрет                   | Только серверное окружение, не PUBLIC_/runtimeConfig |
| Backend URL, вычисляемый по target | Конфиг или configTransformer при build               |

Полный порядок `.env` и `chef.env.ts` — в [руководстве окружения](../../guides/environment/).
