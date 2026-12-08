---
title: Hooks и освобождение ресурсов
description: beforeCommand, afterCommand, onCommandError, отмена и гарантии onDispose.
sidebar:
  order: 3
---

Hooks предназначены для действий вокруг команды: подготовить generated-файлы, проверить доступность сервиса, записать итог или собрать диагностику ошибки. Они регистрируются в синхронном `setup`, но сами могут быть асинхронными.

## Доступные события

```ts
type HookName = "beforeCommand" | "afterCommand" | "onCommandError";

type Hook = (context: CommandContext, error?: unknown) => void | Promise<void>;
```

| Hook             | Когда выполняется                                           |
| ---------------- | ----------------------------------------------------------- |
| `beforeCommand`  | После окончательного resolve, до `command.load()` и handler |
| `afterCommand`   | После успешного завершения handler, до cleanup              |
| `onCommandError` | При ошибке before-hook, loader, handler или after-hook      |

Все hooks одной фазы выполняются последовательно в порядке регистрации, который зависит от графа плагинов. Они не запускаются параллельно. Набор не ограничивается встроенными командами: каждый hook видит и сторонние команды, поэтому обычно нужна проверка `context.command`.

```ts
import { definePlugin } from "@micro-chef/cli";

export const lifecycleLog = definePlugin({
  id: "example:lifecycle-log",
  apiVersion: 1,
  setup(api) {
    api.hooks.register("beforeCommand", (context) => {
      if (context.command === "build") {
        context.logger.info("Начинаем подготовку сборки");
      }
    });

    api.hooks.register("afterCommand", (context) => {
      if (context.command === "build") {
        context.logger.info("Обработчик сборки завершён");
      }
    });

    api.hooks.register("onCommandError", (context, error) => {
      const reason = error instanceof Error ? error.name : "unknown";
      context.logger.error(
        `Команда ${context.command} завершилась с ошибкой ${reason}`,
      );
    });
  },
});
```

Этот after-hook сообщает о завершении handler. После него ещё могут упасть следующие after-hooks или освобождение ресурсов; он не является гарантией окончательного exit code 0.

## Подготовка до сборщика

`beforeCommand` выполняется до lazy import обработчика. Это подходящее место для обязательных generated-исходников, которые нужны компилятору. Например, [OpenAPI-плагин](../openapi/) на dev/build получает итоговый `backends` и генерирует клиента; только после этого начинается handler Rsbuild.

Если действие нужно лишь для build и dev, проверяйте оба имени. Preview тоже имеет сессию, но повторная генерация исходников перед запуском готового артефакта обычно не нужна. Help не создаёт сессию вообще: hooks проектной справки не вызываются.

Для изменения ChefConfig используйте [configTransformers](../../reference/transformers/), поскольку в hook конфиг уже заморожен. Для изменения технической конфигурации Rsbuild используйте [extension point](../extensions/). Hook не получает отдельные command options; они принадлежат handler.

## Время жизни ресурсов

Освобождение регистрируется через `context.onDispose(callback)` сразу после успешного создания ресурса. Callback может возвращать `void` или Promise. Он выполнится после команды как при успехе, так и при ошибке.

```ts
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { definePlugin } from "@micro-chef/cli";

export const buildWorkspace = definePlugin({
  id: "example:build-workspace",
  apiVersion: 1,
  setup(api) {
    api.hooks.register("beforeCommand", async (context) => {
      if (context.command !== "build") {
        return;
      }

      context.signal.throwIfAborted();
      const directory = await mkdtemp(join(tmpdir(), "chef-example-"));
      context.onDispose(() => rm(directory, { recursive: true, force: true }));

      await writeFile(join(directory, "application.txt"), context.app.name);
      context.logger.info("Временный рабочий каталог подготовлен");
    });
  },
});
```

Если запись файла упадёт, cleanup уже зарегистрирован. Если создание каталога упадёт, освобождать ещё нечего. Не откладывайте регистрацию до конца handler: ошибка между созданием ресурса и регистрацией оставит его за пределами управления сессии.

Callbacks выполняются в обратном порядке. Если сначала создано соединение, затем зависящая от него подписка, cleanup сначала закроет подписку, потом соединение. Все callbacks будут попытаны даже при ошибке одного из них; ошибки собираются в `AggregateError`. Повторный `dispose()` не повторяет освобождение. Регистрация нового ресурса после начала disposal запрещена.

## Ошибки hooks

Падение before-hook пропускает оставшиеся before-hooks и handler. Падение after-hook пропускает оставшиеся after-hooks. В обоих случаях запускается вся цепочка `onCommandError`, затем cleanup.

Ошибки error-hooks не заменяют исходную: сессия пишет «Ошибка обработчика onCommandError» и продолжает остальные error-hooks. Поэтому не используйте error-hook как способ превратить ошибку в успех или подменить код выхода. Для восстановления внутри самой операции обрабатывайте ошибку в handler.

Ошибка только при cleanup делает команду неуспешной, но не приводит к отдельному вызову `onCommandError`. Если первоначальная ошибка уже существовала, она остаётся основной, а проблема cleanup логируется отдельно. Ошибки bootstrap/config/setup возникают до сессии и также не доходят до command hooks.

## Отмена

Сессия проверяет `signal` перед before-hooks и после них; CLI дополнительно проверяет его между lazy load и `run`. Внутри длительной операции ваш код отвечает за реакцию на abort. Передавайте `signal` в поддерживающие его API, проверяйте его между шагами и не запускайте следующую порцию работы после отмены.

```ts
import { ChefError, type CommandContext } from "@micro-chef/cli";

export async function fetchStatus(context: CommandContext, url: string) {
  context.signal.throwIfAborted();
  const response = await fetch(url, { signal: context.signal });

  if (!response.ok) {
    throw new ChefError(`Сервис вернул HTTP ${response.status}`, 1);
  }

  return response.text();
}
```

Не выводите URL целиком, если он может содержать credentials или секретный query. Не используйте уже отменённый signal как единственное условие cleanup, которому требуется завершить закрытие ресурса. Сигнал прекращает полезную работу; cleanup всё равно должен попытаться освободить уже полученное.

Для dev/preview стандартный handler ждёт abort через `waitForServer`. При обычной остановке ожидание завершается, затем может выполниться `afterCommand`, после чего идут callbacks закрытия. Общий hook «после команды» не соответствует моменту открытия порта; это особенно важно при измерении времени старта.
