---
title: Контейнеры и окружение запуска
description: Runtime-образ с Bun и dist, env, ConfigMap, ingress, health probes и проверка переносимости артефакта.
sidebar:
  order: 4
---

Контейнер стандартного приложения запускает `dist/server/index.js` под Bun и содержит весь `dist`. Сборка приложения выполняется заранее в окружении с доступными зависимостями. Пакеты Micro Chef в текущем состоянии ещё не опубликованы; пример ниже не предполагает установку `@micro-chef/*` из публичного registry.

## Подготовка конфигурации

Задайте доступный интерфейс production-сервера при build:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  dev: { host: "127.0.0.1", port: 3000 },
  server: { host: "0.0.0.0", port: 8080 },
  runtimeConfig: {
    supportUrl: "APP_SUPPORT_URL",
  },
  backends: [{ from: "/api", to: "http://catalog-api:9000" }],
});
```

В этом примере hostname `catalog-api` должен разрешаться в runtime-сети. Его значение фиксируется при build. Такой подход переносим между окружениями, если в каждом из них одинаковое service DNS указывает на соответствующий backend.

`dev.port: 3000` не влияет на контейнер. `server.port: 8080` сохраняется в артефакте. Установка env с произвольным именем `PORT` не заменит его автоматически.

## Минимальный runtime Dockerfile

После `pnpm exec chef build` положите Dockerfile рядом с каталогом `dist`:

```dockerfile
FROM oven/bun:1.4.5
WORKDIR /app

COPY dist ./dist

ENV NODE_ENV=production
EXPOSE 8080

CMD ["bun", "--no-env-file", "dist/server/index.js"]
```

Это пример runtime-stage с версией Bun, используемой проектом. Доступность выбранного image tag и платформу образа проверяйте в своей среде сборки. Здесь намеренно нет установки зависимостей: runtime получает уже собранный артефакт.

Пример запуска с публичной настройкой:

```sh
docker build -t micro-chef-catalog:local .
docker run --rm -p 8080:8080 --env APP_SUPPORT_URL=https://support.example.com micro-chef-catalog:local
```

`EXPOSE` документирует порт; фактический listener определяется конфигурацией артефакта, а публикация порта — параметрами запуска контейнера. Если вы меняете output directory, согласуйте COPY и CMD.

Не копируйте только `index.js`: frontend и закрытые сжатые файлы также нужны. Для обычных собранных JS-зависимостей исходники и node_modules не нужны. Нативные зависимости, вычисляемые импорты и файлы, которые сервер открывает по произвольным путям, проверяйте отдельно. Наличие успешного локального build не доказывает переносимость таких зависимостей на другую ОС и архитектуру.

## Runtime env

`NODE_ENV=production` включает NDJSON-логи. Это не меняет mode, с которым был собран frontend. `--mode production` и NODE_ENV — разные параметры разных этапов.

`APP_SUPPORT_URL` в примере читается при старте и становится публичной строкой JS. Если переменная отсутствует, сервер не начинает обслуживать приложение. Секреты подключайте отдельными env и читайте только серверным кодом; не добавляйте их в `runtimeConfig` и не сохраняйте в `server.options`.

Для strip ingress можно добавить:

```dotenv
CHEF_DEPLOYMENT_PREFIX=/feature-42
CHEF_APP_PREFIX=/demo-catalog
```

Тогда внешний роутер должен снять `/feature-42/demo-catalog` перед передачей запроса Chef. Прямое обращение к порту контейнера использует внутренние пути. Эти переменные не перенастраивают ingress автоматически. См. [варианты префиксов](../prefixes/).

Standalone не запускает `chef.env.ts`. Если CLI в development получал значения из внешнего сервиса, в контейнере предоставьте эквивалентное окружение собственным механизмом запуска. Автоматического polling, retry или периодического обновления конфигурации у Chef нет.

## ConfigMap для публичных параметров

Пример источника env для контейнера:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: catalog-runtime
data:
  APP_SUPPORT_URL: https://support.example.com
  CHEF_APP_PREFIX: /demo-catalog
```

Фрагмент контейнера Deployment:

```yaml
envFrom:
  - configMapRef:
      name: catalog-runtime
```

После изменения ConfigMap требуется перезапуск контейнеров, например rollout средствами развёртывания. Уже запущенный процесс сохраняет startup-снимок, а открытая вкладка — полученную версию JS. Пересборка образа ради новых значений runtime config не нужна. Подробнее о передаче ConfigMap в env — в [документации Kubernetes](https://kubernetes.io/docs/concepts/configuration/configmap/).

Сама карта bindings, backend mappings, headers, CSP и `basePath` остаются build-time настройками. Если меняется их структура или код сервера, выполните новый build и обновите образ.

## Probes, завершение и ingress

Probes обращаются непосредственно к корневым `/health/startup`, `/health/liveness` и `/health/readiness` на порту 8080. Непустой `basePath` и внешние префиксы не добавляются к этим путям. Полный пример и семантика доступны в [health checks](../../server/health/).

Учитывайте до пяти секунд на завершение HTTP и семисекундный внешний бюджет остановки. `terminationGracePeriodSeconds` должен покрывать этот интервал и ваш `preStop`. Chef не задерживает shutdown на фиксированное время распространения readiness: работу ingress и удаление экземпляра из балансировки согласует инфраструктура.

Reverse proxy отвечает за TLS, корректный rewrite префиксов, WebSocket upgrade и при необходимости streaming. Chef выставляет `X-Accel-Buffering: no` для API-прокси, но это не управляет буферизацией request body внешней системой. Location и cookie paths также не переписываются.

## Проверка готового артефакта

После переноса проверьте готовность процесса, HTML, один hashed asset, manifest при включённой federation, собственный API и backend-прокси. При runtime config сравните два запуска одного build с разными публичными env. Для feature-пути проверьте не только HTML, но и динамический чанк, URL собственного API и WebSocket.

Это перечень действий для вашего развёртывания, а не утверждение, что оно уже проверено. Проект не выполняет деплой из `chef build`, не проверяет доступность backend в стартовой сводке и не подтверждает Windows/Linux-совместимость конкретного пользовательского server module локальным запуском на macOS.
