---
title: Точка входа для Kubernetes
description: Как удалить корневой index.html у remote и сохранить страницу у приложений с самостоятельной навигацией.
---

Если remote загружается только через Federation, его можно собирать без
отдельной стартовой страницы. Добавьте `@micro-chef/plugin-kubernetes-entry-point`
в [зависимости](../../getting-started/installation/) проекта или общего пресета
и подключите плагин явно.

```ts
import { defineConfig } from "@micro-chef/cli";
import { createKubernetesEntryPointPlugin } from "@micro-chef/plugin-kubernetes-entry-point";

export default defineConfig({
  app: { scope: "demo", name: "widgets" },
  plugins: [createKubernetesEntryPointPlugin()],
});
```

Плагин срабатывает после успешного `chef build --mode prod --target kubernetes`.
Он удаляет только `index.html` в корне итогового каталога сборки, включая
каталог из `--out-dir`. Вложенные HTML, манифесты и JS остаются на месте.
Если файла нет, сборка завершается успешно. Режим по умолчанию `production`
сохраняет страницу.

Если плагин подключён в общем пресете, для приложений с собственной страницей
задайте в корне `chef.config.ts` поле
`attributes: { "save-k8s-prod-entry-point": "true" }`.
Плагин проверяет строку `"true"` после всех трансформеров. Одноимённые ключи
в `app.attributes`, remotes и бэкендах не влияют на результат.
