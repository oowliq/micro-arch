---
title: Host и remote на практике
description: Два локальных React-приложения с типизированным удалённым компонентом и переходом к preview.
sidebar:
  order: 2
---

Пример создаёт remote `@demo/widgets` на порту 3001 и host `@demo/shell` на порту 3000. Host загружает React-компонент `Counter`; собственная страница remote тоже может работать независимо. Подготовьте два проекта с локально подключёнными пакетами Micro Chef по [инструкции установки](../../getting-started/installation/). Пакеты ещё не опубликованы: приведённые импорты не означают, что их уже можно установить из публичного registry.

Обоим проектам нужны runtime-зависимости `react` и `react-dom`; для TypeScript — TypeScript и React-типы. JSX, Sass и обработка CSS Modules уже включены в стандартный backend. В каждом package.json удобно иметь scripts `dev: "chef dev"`, `build: "chef build"`, `preview: "chef preview"`, `types: "chef types"`.

## Remote

Файл `widgets/chef.config.ts`:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "widgets" },
  dev: { host: "127.0.0.1", port: 3001 },
  server: { host: "127.0.0.1", port: 3001 },
  federation: {
    exposes: { "./Counter": "./src/Counter.tsx" },
    shared: {
      react: { singleton: true, requiredVersion: "^19.3.1" },
      "react-dom": { singleton: true, requiredVersion: "^19.3.1" },
    },
  },
  rsbuild: {
    configure(config) {
      config.server = {
        ...config.server,
        cors: { origin: ["http://127.0.0.1:3000"] },
      };
    },
  },
});
```

CORS здесь нужен для прямой загрузки с другого origin в preview обычной сборки; в dev remote проходит через автоматический proxy host. Если используете другие React-версии или localhost вместо 127.0.0.1, согласуйте диапазоны и origin в обоих проектах.

Файл `widgets/src/Counter.tsx`:

```tsx
import { useState } from "react";

export interface CounterProps {
  initialValue?: number;
}

export default function Counter({ initialValue = 0 }: CounterProps) {
  const [value, setValue] = useState(initialValue);

  return (
    <button type="button" onClick={() => setValue((previous) => previous + 1)}>
      Счётчик: {value}
    </button>
  );
}
```

Файл `widgets/src/index.ts`:

```ts
import("./bootstrap");
```

Файл `widgets/src/bootstrap.tsx`:

```tsx
import { createRoot } from "react-dom/client";
import Counter from "./Counter";

const root = document.getElementById("root");

if (!root) {
  throw new Error("Не найден контейнер root");
}

createRoot(root).render(<Counter />);
```

Асинхронный bootstrap даёт federation runtime возможность подготовить shared до исполнения кода, который использует React. Не переносите React-импорты в синхронный entry без понимания этого порядка.

## Host

Файл `shell/chef.config.ts`:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "shell" },
  dev: { host: "127.0.0.1", port: 3000 },
  server: { host: "127.0.0.1", port: 3000 },
  federation: {
    remotes: [
      {
        name: "@demo/widgets",
        entry: "http://127.0.0.1:3001/mf-manifest.json",
      },
    ],
    shared: {
      react: { singleton: true, requiredVersion: "^19.3.1" },
      "react-dom": { singleton: true, requiredVersion: "^19.3.1" },
    },
  },
});
```

Файл `shell/src/index.ts` также содержит `import("./bootstrap")`. Файл `shell/src/bootstrap.tsx`:

```tsx
import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";

const Counter = lazy(() => import("@demo/widgets/Counter"));
const root = document.getElementById("root");

if (!root) {
  throw new Error("Не найден контейнер root");
}

createRoot(root).render(
  <main>
    <h1>Панель приложения</h1>
    <Suspense fallback={<p>Загружаем виджет…</p>}>
      <Counter initialValue={5} />
    </Suspense>
  </main>,
);
```

`Suspense` показывает состояние загрузки. Ошибка сети или несовместимый export требует отдельного React error boundary, если приложение должно продолжать работу без виджета. Пример показывает минимальную загрузку, а не полный UX восстановления.

## TypeScript в обоих проектах

Создайте `tsconfig.json` в каждом корне. Для уже существующего tsconfig сохраните необходимые параметры и mappings:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "paths": { "*": ["./@mf-types/*"] }
  },
  "include": ["src"]
}
```

Загруженные декларации появятся в `shell/@mf-types` после запуска host либо `chef types`; Chef не добавляет paths автоматически. До получения типов TypeScript может сообщать, что remote-модуль не найден. Не маскируйте это бессрочной декларацией `any`: сначала проверьте публикацию архива remote.

## Запуск

В терминале remote, из каталога `widgets`:

```sh
pnpm exec chef dev
```

После готовности remote запустите в отдельном терминале, из `shell`:

```sh
pnpm exec chef dev
```

Откройте `http://127.0.0.1:3000/`: должен отобразиться счётчик с начальным значением 5. Manifest remote доступен по `http://127.0.0.1:3001/mf-manifest.json`. В dev Network браузера покажет ресурсы remote через служебный proxy host; это ожидаемо при абсолютном entry тоже.

Если host стартовал раньше remote, обновите типы после готовности remote:

```sh
pnpm exec chef types
```

## Preview и один домен

Остановите оба dev-сервера. В каждом проекте выполните `pnpm exec chef build`, затем `pnpm exec chef preview` в отдельных терминалах. Сначала соберите и запустите remote, чтобы host мог получить актуальные типы. Preview ничего не пересобирает; порты в примере сохраняются через `server`.

Для общего origin можно вместо абсолютного entry использовать `remotes: ["@demo/widgets"]`. Тогда ожидаемый URL — `/demo-widgets/mf-manifest.json`. У remote задайте `basePath: "/demo-widgets"`, если ingress сохраняет этот путь, или runtime `CHEF_APP_PREFIX=/demo-widgets`, если ingress его снимает. Это разные схемы размещения: не дублируйте префикс одновременно в обоих местах без необходимости.

Для dev со строковым remote потребуется `federation.devOrigin`; для получения типов вне dev — `federation.typesOrigin`. Обычный production build не включает proxy автоматически. Если он нужен, смотрите [режим build --proxy-remotes](../proxy/).
