---
title: React, Sass и CSS Modules
description: Встроенные возможности стандартного backend и подключение стилей.
sidebar:
  order: 5
---

Стандартный Rsbuild backend Micro Chef автоматически подключает React,
Sass и генерацию declarations для CSS Modules. Отдельно устанавливать
Rsbuild-плагины этих возможностей в приложение не нужно.
Runtime-зависимости React и их TypeScript-типы принадлежат самому приложению.

## Entry с JSX

Если основной файл — `src/index.tsx`, укажите его явно:

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: {
    scope: "demo",
    name: "catalog",
    entry: "./src/index.tsx",
  },
  federation: false,
});
```

В существующих примерах репозитория уже установлены `react`, `react-dom`,
`@types/react` и `@types/react-dom`. Для нового проекта используйте совместимые
версии из его dependency policy. Не добавляйте вторую копию `pluginReact`:
стандартный backend уже обеспечивает React-преобразования.

## Глобальные стили

```ts
import "./styles.scss";
```

Например, `src/styles.scss`:

```scss
$accent: #3455db;

body {
  margin: 0;
  font-family: system-ui, sans-serif;
  color: #172033;
}

a {
  color: $accent;
}
```

Поддерживаются `.scss` и `.sass`. Глобальные селекторы остаются глобальными:
при нескольких remote они могут влиять друг на друга. Для изолированных
компонентов используйте CSS Modules.

## CSS Modules и типы

`src/Card.module.scss`:

```scss
.card {
  padding: 1rem;
  border: 1px solid currentColor;
  border-radius: 0.75rem;
}

.title {
  margin-block: 0 0.5rem;
}
```

`src/Card.tsx`:

```tsx
import styles from "./Card.module.scss";

export function Card() {
  return (
    <article className={styles.card}>
      <h2 className={styles.title}>Каталог</h2>
      <p>Компонент со своими стилями.</p>
    </article>
  );
}
```

При dev/build рядом с импортированными `.module.css`, `.module.scss` и
`.module.sass` создаются `.d.ts` с именами классов. Это даёт редактору
автодополнение и позволяет обнаружить опечатку в `styles.title` при typecheck.
До первого dev/build generated-файла может ещё не быть. Если typecheck CI
использует такие declarations, генерируйте их перед проверкой либо задайте
явную политику хранения в проекте.

## Tailwind CSS 3

Отдельный Chef-плагин `@micro-chef/plugin-tailwind` содержит Tailwind CSS 3
и PostCSS. Добавьте пакет в devDependencies приложения или dependencies
своего Chef-пресета и подключите фабрику:

```ts
import { defineConfig } from "@micro-chef/cli";
import { createTailwindPlugin } from "@micro-chef/plugin-tailwind";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  plugins: [createTailwindPlugin()],
});
```

Плагин включается в `chef dev` и `chef build`, только если в корне приложения
есть Tailwind-конфиг. Поиск идёт в порядке `tailwind.config.js`, `.cjs`, `.mjs`,
`.ts`, `.cts`, `.mts`; используется первый найденный файл. Конфиг пресета
не подставляется вместо конфига приложения. Без файла PostCSS-настройки
не меняются. В стандартный пресет плагин не включён.

Пример `tailwind.config.ts`:

```ts
export default {
  content: {
    relative: true,
    files: ["./src/**/*.{html,js,jsx,ts,tsx}"],
  },
  theme: { extend: {} },
  plugins: [],
};
```

`relative: true` привязывает пути `content` к Tailwind-конфигу, а не к рабочему
каталогу процесса. Затем импортируйте `src/styles.css` из entry приложения:

```css
@tailwind base;
@tailwind components;
@tailwind utilities;
```

Отдельные зависимости `tailwindcss`, `postcss` и файл `postcss.config.*`
для этой обработки не нужны. Префиксы CSS обрабатывает стандартный Rsbuild
через Lightning CSS; дополнительный Autoprefixer не требуется.
Существующие PostCSS-плагины сохраняются. При переходе с ручной настройки
удалите из неё повторную регистрацию `tailwindcss`.

Tailwind-конфиг загружается лениво при компиляции CSS. `--help` и `preview`
его не исполняют; ошибочный конфиг приводит к ошибке компиляции.
После добавления или удаления Tailwind-конфига перезапустите `chef dev`.
Tailwind CSS 4 этим плагином не поддерживается.

## React и Federation

Автоматическая поддержка JSX не делает React shared-зависимостью.
Host и remote явно согласуют `shared`, включая `singleton` и диапазоны версий.
Это особенно важно, когда remote экспортирует React-компонент, использующий
хуки. Полный пример есть в [Host и remote](../../federation/host-remote/).

Диагностика лишних render через React Scan описана в
[руководстве разработки](../development/). Анализ размера production-сборки —
в разделе [Rsdoctor](../build-preview/).
