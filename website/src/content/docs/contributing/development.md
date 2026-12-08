---
title: Разработка Micro Chef
description: Карта пакетов, обязательные проверки и правила изменения контрактов.
sidebar:
  order: 1
---

## Карта репозитория

| Каталог                             | Ответственность                                          |
| ----------------------------------- | -------------------------------------------------------- |
| `packages/core`                     | Plugin graph, registry, sessions, hooks, ресурсы, Logger |
| `packages/cli`                      | Конфигурация, env, parsing, сигналы, presets, create     |
| `packages/plugin-rsbuild`           | Команды build/dev/preview, композиция сборщика           |
| `packages/plugin-module-federation` | Manifest, remotes, types, runtime plugins                |
| `packages/server`                   | Общие типы, provider, HTTP-контракты                     |
| `packages/plugin-elysia`            | Конкретный dev/production-сервер                         |
| `packages/runtime`                  | Браузерные appUrl, deploymentPath и runtime config       |
| `packages/plugin-openapi`           | Генерация клиента через Kubb                             |
| `examples`                          | Host/remote и пример командного плагина                  |
| `tests`                             | Compatibility, integration, Chromium и package fixtures  |
| `website`                           | Этот сайт документации                                   |
| `docs`                              | Инженерные контракты, STATUS, дизайн и планы             |

Подробнее о границах — [архитектура](../../concepts/architecture/).
Core не импортирует Rsbuild, MF, CLI-parser или Elysia.

## Подготовка

```sh
pnpm install --frozen-lockfile
pnpm build:packages
pnpm exec playwright install chromium
```

Для Linux CI браузеру могут потребоваться системные библиотеки; текущий
workflow устанавливает Chromium через `playwright install --with-deps chromium`.
Полный набор зависимостей обслуживается pnpm; не создавайте lockfile другого
менеджера. Пакеты собираются tsdown с общей конфигурацией.

## Проверки

| Команда                 | Что проверяет                                    |
| ----------------------- | ------------------------------------------------ |
| `pnpm format:check`     | Форматирование Bun                               |
| `pnpm lint`             | Biome lint                                       |
| `pnpm build:packages`   | Все runtime-пакеты через tsdown                  |
| `pnpm typecheck`        | Типы пакетов, workspace и сайта                  |
| `pnpm test:unit`        | Unit-тесты пакетов                               |
| `pnpm test:integration` | Совместимость и реальные CLI/server subprocess   |
| `pnpm test:browser`     | Приложения в Chromium                            |
| `pnpm verify:package`   | Tarballs и чистый потребитель вне workspace      |
| `pnpm docs:build`       | Статический сайт документации                    |
| `pnpm docs:check`       | Ссылки, якоря, поиск и мобильная навигация сайта |
| `pnpm check`            | Общий набор, включая документацию                |

Turbo управляет зависимостями задач. Unit-тесты читают исходники, а
subprocess/примеры — собранные пакеты. Интеграционные проверки не кешируются.
Для принудительного повторения кешируемых задач используйте `--force` Turbo
или установленный в окружении `TURBO_FORCE=true`.

## Рабочий процесс

Перед изменениями прочитайте `AGENTS.md`, `README.md`, `docs/STATUS.md` и
`docs/REFACTOR.md`, проверьте `git status`. Исторические планы описывают
намерения; фактическое поведение проверяется по коду и тестам.

Сначала зафиксируйте наблюдаемый контракт, затем внесите изменение и
проверьте его целевым тестом. Для существенного JS/TS-кода обязательны
craftsmanship review и отдельный проход упрощения. Не меняйте поведение
ради меньшего количества строк и не создавайте абстракции без задачи.

После изменения публичного поведения обновляйте соответствующую страницу
сайта и owning engineering-документ. `STATUS.md` содержит фактические
результаты проверки и блокеры; старые этапы сохраняются в `STATUS-HISTORY.md`.

## Платформы

Windows x64, Linux и macOS — целевые окружения. Учитывайте `.cmd/.ps1`, пути
с пробелами, junction, регистр путей и различия сигналов. Не добавляйте
Unix-only shell scripts в общий workflow. Успешный macOS-прогон не заменяет
Windows CI. Принудительное завершение не проверяет graceful shutdown.

## Поддержка документации

Новая возможность должна иметь не только список параметров, но и сценарий:
зачем она нужна, минимальный пример, порядок выполнения, ошибки и ограничения.
Проверки сайта и правила ссылок описаны [отдельно](../documentation/).
