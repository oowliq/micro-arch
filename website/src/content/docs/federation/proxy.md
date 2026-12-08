---
title: Прокси ресурсов и API remote
description: Автоматический dev-прокси, opt-in production proxy, маршруты, credentials и ограничения транспорта.
sidebar:
  order: 4
---

Прокси позволяет host отдавать ресурсы и серверные запросы объявленных remotes через свой origin. В dev он включается автоматически. В production это явное решение при build: обычная сборка сохраняет прямые entry, а `--proxy-remotes` записывает proxy-маршруты в серверный артефакт.

Chef не обнаруживает соседние приложения автоматически. Разрешены только remotes из конфигурации и пути внутри их upstream-каталогов. Backend-маршруты remote исполняет его собственный сервер; host не читает и не копирует конфигурацию backends удалённого проекта.

## Сравнение режимов

| Режим                                             | Ресурсы через host | API/WS через host                   | Credentials API по умолчанию |
| ------------------------------------------------- | ------------------ | ----------------------------------- | ---------------------------- |
| `chef dev`                                        | Да                 | Да, для каждого объявленного remote | Передаются                   |
| `chef build`                                      | Нет                | Нет                                 | Не применяется               |
| `chef build --proxy-remotes`, без `serverProxy`   | Да, GET/HEAD       | Нет                                 | Не применяется               |
| `chef build --proxy-remotes`, с `serverProxy: {}` | Да                 | Да                                  | Удаляются                    |
| То же, `serverProxy: { credentials: true }`       | Да                 | Да                                  | Передаются                   |

Resource-транспорт всегда отдельный: только GET/HEAD и без credentials, даже когда серверный API-транспорт их разрешает. В dev `serverProxy: { credentials: false }` отключает передачу credentials конкретному remote, но не отключает сам API proxy.

## Источник remote

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "shell" },
  dev: { host: "127.0.0.1", port: 3000 },
  federation: {
    devOrigin: "https://apps.example.com",
    typesOrigin: "https://apps.example.com",
    remotes: [
      "@demo/layout",
      {
        name: "@demo/widgets",
        entry: "http://127.0.0.1:3001/mf-manifest.json",
        serverProxy: { credentials: false },
      },
    ],
  },
});
```

Layout приходит с `https://apps.example.com/demo-layout/mf-manifest.json`, widgets — с локального порта 3001. Абсолютный entry не дополняется devOrigin. Для root-relative entry в проксируемом режиме devOrigin обязателен: локальному серверу нужен конкретный upstream. Сообщение ошибки называет remote и просит origin либо абсолютный entry.

`typesOrigin` в примере указан отдельно для build и `chef types`; скачивание деклараций не идёт через browser proxy и имеет [собственный выбор origin](../types/).

## Маршруты dev

При пустом basePath для `@demo/layout` Chef создаёт:

```text
/__chef/apps/demo-layout/assets/… → ресурсы remote
/__chef/apps/demo-layout/server/… → HTTP/WebSocket API remote
/demo-layout/…                   → обычный публичный путь remote
```

Служебные assets/server маршруты монтируются под basePath host. Например, с `basePath: "/shell"` они начинаются `/shell/__chef/apps/…`. Автоматический публичный путь `/demo-layout` остаётся от корня локального origin, независимо от basePath host.

Публичный путь берётся из каталога manifest. Entry `/custom/layout/mf-manifest.json` даёт `/custom/layout`. Если manifest находится в корне upstream origin, используется путь из имени `/<scope-name>` вместо перехвата `/`: для локального widgets из примера это `/demo-widgets`.

```text
POST http://127.0.0.1:3000/demo-layout/api/events
  → POST https://apps.example.com/demo-layout/api/events
```

API transport сохраняет метод, тело и query; поддерживает WebSocket. По умолчанию dev передаёт Cookie и Authorization, а ответ может содержать Set-Cookie. Отключение credentials через поле remote полезно, когда upstream не должен получать сессию текущего host.

Явные локальные handlers и backends имеют приоритет над автоматическими публичными путями. Для вложенных mounts выбирается наиболее длинный. Два remote с одним публичным mount отклоняются; пересечение публичного remote mount с непустым basePath host тоже вызывает ошибку. Это предотвращает неоднозначный выбор приложения до запуска сервера.

## Свой API внутри remote

В удалённом модуле используйте адрес собственной компиляции:

```ts
import { appUrl } from "@micro-chef/runtime";

export async function loadProfile() {
  const response = await fetch(appUrl("/api/profile"));

  if (!response.ok) {
    throw new Error("Не удалось загрузить профиль");
  }

  return response.json();
}
```

При proxy runtime распознаёт служебный asset URL и выбирает соответствующий server URL. При прямой загрузке обращается к собственному origin remote. Ручной `fetch("/api/profile")` использует origin страницы host и не означает API remote. `appUrl` нужен в том числе для nested remotes; helper не требует собственного HTML удалённого приложения.

При CDN или нестандартном publicPath задайте `server.publicUrl` в конфиге remote. Правила feature deployment, внешних префиксов и publicUrl описаны в [размещении](../../deployment/prefixes/). `@micro-chef/runtime` нельзя объединять через shared.

## Proxy production-сборки

```sh
pnpm exec chef build --proxy-remotes
pnpm exec chef preview
```

Без `serverProxy` build сохраняет только ресурсные маршруты вида `<basePath>/__chef/remotes/demo-layout/`. Через них может прийти и JS со встроенным runtime config, но попытка `appUrl` для произвольного API выдаст ошибку: ресурсный transport не является серверным.

Чтобы добавить API/WS, используйте объектный remote:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "shell" },
  federation: {
    remotes: [
      {
        name: "@demo/layout",
        entry: "https://apps.example.com/demo-layout/mf-manifest.json",
        serverProxy: {},
      },
    ],
  },
});
```

При сборке с `--proxy-remotes` появятся отдельные `/__chef/apps/demo-layout/assets/` и `/__chef/apps/demo-layout/server/`. Поле `serverProxy` само по себе не включает proxy в обычном build. Preview и standalone читают сохранённые маршруты; изменение исходной конфигурации или env devOrigin после build не перенаправит уже собранный proxy.

В production API-транспорте Cookie, Authorization, Proxy-Authorization и ответный Set-Cookie удаляются по умолчанию. Если upstream должен обслуживать сессию host, укажите `serverProxy: { credentials: true }` именно для него. Это разрешение передачи credentials выбранному серверу, а не автоматическая настройка его аутентификации или cookies.

## Границы транспорта

Resource proxy передаёт поток ответа и сохраняет сжатое содержимое; он не переписывает manifest, JS или CSS. Если manifest указывает абсолютный CDN publicPath, такие assets могут по-прежнему уходить напрямую на CDN. Для сохранения загрузок через entry используйте согласованный `assetPrefix: "auto"` на remote. Proxy не исправляет произвольные абсолютные URL внутри прикладного кода.

Resource redirect не поддерживается: ответ 301/302/303/307/308 превращается в 502 с диагностикой о необходимости конечного entry/пути. Обычные HTTP-статусы upstream, например 404 и 304, сохраняются. Таймаут ресурсного запроса — 30 секунд; при нём возвращается 504, при недоступном upstream — 502, при неподдерживаемом методе — 405. Недопустимый путь с закодированным выходом из каталога отклоняется до запроса upstream.

API proxy не переписывает `Location`, Cookie Path или Domain. Redirect с абсолютным upstream URL и cookie, рассчитанная на другой домен или mount, требуют согласования в приложении/инфраструктуре. Общая фильтрация hop-by-hop заголовков сохраняется для HTTP-передачи; поддержка proxy не означает произвольного туннеля к любому адресу.

Имена `@demo-tools/catalog` и `@demo/tools-catalog` различаются как scoped-имена, но дают одинаковый сегмент `demo-tools-catalog`; такой конфликт служебных путей отклоняется. Сегмент `__chef` зарезервирован в пользовательских mounts и entry. Выбирайте конечные доступные manifest URL и уникальные публичные пути remotes.

Наконец, автоматический proxy не обещает сквозной remote HMR. Local Fast Refresh и доставка удалённых assets решают разные задачи; после изменения удалённой сборки может понадобиться обновление страницы host. Для проблем с загрузкой проверяйте отдельно manifest, JS/CSS, API и декларации: у них разные источники, политики credentials и жизненный цикл.
