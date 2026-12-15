# Генерация API через Kubb

Плагин `@micro-chef/plugin-openapi` генерирует TypeScript-типы и fetch-клиенты
из OpenAPI бэкендов. Подключается явно; отдельный `kubb.config.ts` не нужен.

```ts
import { defineConfig } from "@micro-chef/cli";
import { createOpenApiPlugin } from "@micro-chef/plugin-openapi";

export default defineConfig({
  app: { scope: "demo", name: "catalog" },
  backends: [
    { from: "/api/catalog", to: "https://api.example.com/catalog" },
    { from: "/api/reports", to: "https://api.example.com/reports" },
  ],
  plugins: [
    createOpenApiPlugin({
      schema: (backend) => `${backend.to.replace(/\/$/, "")}/openapi.json`,
      outputDir: "src/generated",
    }),
  ],
});
```

`chef openapi` запускает генерацию отдельно. `chef types` выполняет её в полном объёме,
если не передан `--exclude openapi`. `chef dev` и `chef build` запускают
её один раз перед своим обработчиком, до компиляции импортов. Preview и help
не генерируют код. Изменения удалённой схемы не отслеживаются: запустите команду
повторно или перезапустите dev. Ошибка генерации останавливает запуск/сборку.
В CI бэкенды должны быть доступны на этапе `chef build`.

## Callback схемы

`schema(backend)` получает итоговые `from`, `to`, `attributes` после пресетов
и configTransformers. Callback возвращает абсолютный HTTP(S) URL схемы,
может быть async и может вернуть `undefined`, чтобы пропустить backend:

```ts
createOpenApiPlugin({
  schema: (backend) => {
    if (backend.attributes?.openapi === "disabled") {
      return undefined;
    }

    return `${backend.to}/v3/api-docs`;
  },
  outputDir: "src/generated",
});
```

Kubb читает JSON/YAML. URL не выводится в логах; user/password и fragment в URL
отклоняются. Query-параметры допустимы. Генерация одного backend ограничена
30 секундами и отменяется сигналом CLI. Внешние `$ref` разрешены только на
том же host:port; доступ к локальным файлам из схемы запрещён.

В сгенерированном клиенте и MSW используется публичный префикс `backend.from`.
Например, операция `/products` для `from: "/api/catalog"` обращается к
`/api/catalog/products`. Внутренний `to` в клиент не переносится.
Префикс из `to` должен соответствовать путям схемы с учётом правил backend-прокси.
Поля `servers` самой схемы, отдельных путей и операций игнорируются при генерации:
они не могут переопределить публичный префикс или добавить внутренние адреса в runtime.

## Каталоги

Строка `outputDir` — общий родительский каталог относительно root проекта.
Подпапка формируется из `from`: `/api/catalog` → `backend-api-catalog`,
`/` → `backend-`. Префикс `backend-` также избегает зарезервированных имён Windows.
Внутри находятся `types`, `clients`, runtime `.kubb` и включённые дополнительные
артефакты. Для точных путей используйте callback:

```ts
createOpenApiPlugin({
  schema: (backend) => `${backend.to}/openapi.json`,
  outputDir: (backend) =>
    backend.from === "/api/catalog" ? "src/api/catalog" : "src/api/reports",
});
```

Пути должны находиться внутри root, вне `.git` и `node_modules`, без symlink
или junction. Совпадающие или вложенные друг в друга каталоги отклоняются до
генерации; при коллизии имён используйте callback. Сравнение каталогов не учитывает
регистр, чтобы одна конфигурация безопасно работала на macOS, Windows и Linux.

Каждый конечный каталог целиком принадлежит генератору. Он должен отсутствовать,
быть пустым или содержать маркер `.chef-openapi.json` от предыдущего запуска.
Плагин не перезаписывает непустые пользовательские каталоги. Не добавляйте свои
файлы в управляемую папку. После успешной генерации результат заменяется целиком,
поэтому удалённые операции и отключённые генераторы не оставляют старые файлы.
Ошибка получения/разбора схемы сохраняет прежний результат этого backend.
Бэкенды обновляются последовательно: ошибка последующего не откатывает предыдущие.
Пропущенные или удалённые из конфигурации бэкенды автоматически не удаляются.

## Дополнительные генераторы

Читается `package.json` **приложения**, расположенный в root. Учитываются прямые
`dependencies`, `devDependencies`, `optionalDependencies`, `peerDependencies`.
Транзитивные зависимости и package.json родительского workspace не учитываются.

| Зависимость приложения           | Что генерируется                              |
| -------------------------------- | --------------------------------------------- |
| Нет дополнительных библиотек     | TypeScript-типы и fetch-клиент                |
| `@faker-js/faker`                | Фабрики тестовых данных                       |
| `@tanstack/react-query`          | Query/mutation factories, ключи и React hooks |
| `msw`                            | MSW handlers и общий список обработчиков      |
| `msw` вместе с `@faker-js/faker` | MSW handlers с данными Faker                  |

Без Faker MSW принимает данные, переданные при создании обработчика.
Включение определяется наличием имени зависимости; плагин не устанавливает
runtime-библиотеки в приложение. TanStack здесь — React Query.

Закреплены Kubb/adapter 5.29.3, TypeScript generator 6.0.5, fetch 6.7.5,
React Query generator 5.14.4, Faker generator 5.6.7, MSW generator 6.3.9.
Сгенерированные файлы проверены с `@faker-js/faker` 10.6.0,
`@tanstack/react-query` 5.108.4 и `msw` 3.0.8. MSW-генератор этой версии
использует `msw/http` и требует MSW 3; MSW 2 не поддерживается.

Описание upstream: [fetch](https://kubb.dev/extensions/kubb-labs/plugin-fetch),
[React Query](https://kubb.dev/extensions/kubb-labs/plugin-react-query/options),
[MSW](https://kubb.dev/extensions/kubb-labs/plugin-msw).
