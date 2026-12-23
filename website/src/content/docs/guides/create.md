---
title: Создание проекта из шаблона
description: GitLab, HBS-шаблоны, переменные и восстановление после ошибок.
sidebar:
  order: 1
---

`chef create` создаёт проект из HBS-шаблона в GitLab-репозитории и
запускает `pnpm install` внутри нового каталога. Команде не нужны
`chef.config.ts` и зависимости создаваемого приложения. Сам CLI и Bun должны
быть установлены. Конфигурация, `.env`, `chef.env.ts` и плагины текущего
проекта не загружаются.

## Запуск

В окружении должен быть `GL_TOKEN` с доступом к API репозитория шаблонов.

```sh
chef create my-app
chef create my-app --template react-app --scope demo
chef create my-app --repository https://gitlab.example.com/team/platform --templates-path tools/templates --template react-app --scope demo
chef create my-app --repository https://gitlab.example.com/team/templates --ref v1.0.0
chef create my-app --template react-app --scope demo --set description="Пример приложения" --skip-install
chef create --help
```

Репозиторий выбирается в таком порядке:

1. `--repository`.
2. Переменная окружения `CHEF_TEMPLATES_REPOSITORY`.
3. `defaultTemplatesRepository` в
   `packages/cli/src/create/defaults.ts`.

В исходниках дефолтный адрес намеренно пустой. После его заполнения нужно
пересобрать CLI. Реальный адрес общего репозитория в проект не добавлен.
Без адреса команда сообщает, как его задать.

`--ref` принимает ветку, тег или SHA; без него GitLab отдаёт default branch.
Для воспроизводимого результата используйте SHA.

Для монорепозитория укажите каталог с шаблонами относительно его корня.
Приоритет от высшего к низшему — `--templates-path`, `CHEF_TEMPLATES_PATH`,
`defaultTemplatesPath` в `defaults.ts`. По умолчанию путь пустой, и Chef
запрашивает весь репозиторий. При заданном пути Chef запрашивает у GitLab
один архив выбранного каталога через параметр `path`. Используйте `/` даже
на Windows. Завершающий слеш необязателен, сегменты `.` и `..` запрещены.

Например, для `tools/templates/react-app/template.json` передайте
`--templates-path tools/templates --template react-app`.

URL проекта допускает подгруппы и завершающее `.git`. Требуется HTTPS;
HTTP разрешён только для loopback. Установки GitLab под URL-префиксом
не поддерживаются: используется `/api/v4` на origin указанного URL.

В терминале Chef предлагает выбрать шаблон и запрашивает недостающие параметры.
Единственный шаблон выбирается автоматически. В CI/pipe вопросов
нет: нужны `--template` при нескольких шаблонах и значения обязательных
переменных через flags или defaults из manifest.

`--name` задаёт имя приложения (без флага берётся default из manifest шаблона,
а затем имя нового каталога), `--scope` —
scope. Оба значения соответствуют правилам `app.name`/`app.scope`:
строчные латинские буквы, цифры, дефис, underscore; первый символ — буква/цифра.
Для остальных строковых переменных повторяется `--set ключ=значение`.
Неизвестные переменные и повторные значения отклоняются.
`--root` задаёт базу относительного каталога; `--config`, `--mode`, `--target`
и `--project` к create не применяются. `--debug` остаётся доступен.

## Репозиторий шаблонов

Каждый шаблон — отдельный каталог внутри выбранной папки (по умолчанию в корне репозитория):

```text
react-app/
  template.json
  files/
    package.json.hbs
    chef.config.ts.hbs
    tsconfig.json
    .gitignore
    src/
      index.tsx
    public/
      logo.svg
```

`template.json`:

```json
{
  "name": "React-приложение",
  "description": "Начальный проект Micro Chef",
  "variables": {
    "scope": {
      "message": "Scope приложения",
      "default": "demo"
    },
    "description": {
      "message": "Описание приложения",
      "required": false,
      "default": ""
    }
  }
}
```

`name` обязателен, `description` и `variables` необязательны. Каждая переменная
содержит `message`, необязательные строковый `default` и boolean `required`
(по умолчанию true). Ключи начинаются со строчной латинской буквы, далее
латинские буквы, цифры, underscore; `constructor` и `prototype` запрещены.
`name` и `scope` встроены: manifest может менять их вопросы и defaults,
но не делать их необязательными. Флаги CLI имеют приоритет над defaults.
Optional переменная без значения доступна в HBS как пустая строка.
Все значения — строки; например, строка `"false"` не является boolean false.

`chef.config.ts.hbs`:

```text
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: {
    scope: {{json scope}},
    name: {{json name}},
    entry: "./src/index.tsx",
  },
});
```

Пример фрагмента `package.json.hbs`:

```text
{
  "name": "@{{scope}}/{{name}}",
  "description": {{json description}},
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "chef dev",
    "build": "chef build",
    "preview": "chef preview"
  }
}
```

Добавьте в шаблон доступные в вашем registry версии `@micro-chef/cli`,
runtime-зависимости приложения и нужные scripts. Пример выше показывает
подстановки, а не полный manifest зависимостей. Генератор не подменяет
версии и не дописывает package.json. Шаблон должен создавать `package.json`
с JSON-объектом и `chef.config.ts`; для инструкции `pnpm dev` предусмотрите
соответствующий script.

Обрабатываются только файлы `.hbs`, расширение удаляется. Остальные файлы,
включая картинки и dotfiles, копируются побайтно. Имена файлов не рендерятся.
Handlebars работает с `strict: true`, `noEscape: true`: HTML-экранирования нет.
Для произвольной строки JSON/TS используйте `{{json variable}}` **без внешних
кавычек**. Отделяйте закрывающую `}` JSON от `}}` HBS пробелом или переводом
строки. Доступны встроенные блоки Handlebars; пользовательские JS helpers,
partials и hooks из репозитория не загружаются.

## Запись, установка и ошибки

Назначение должно быть новым каталогом: существующий, даже пустой, отклоняется.
Файлы сначала полностью проверяются и рендерятся. При ошибке HBS новый каталог
не создаётся; при ошибке записи незавершённый каталог очищается. После создания
проекта запускается `pnpm install` с выводом в текущий терминал.
`--skip-install` пропускает этот шаг.

Автоматическая установка использует `pnpm install --ignore-workspace`, чтобы
не менять родительский workspace при создании проекта внутри монорепозитория.
Генерируется самостоятельный проект; присоединение к существующему workspace
выполняется отдельно. Для повторной изолированной установки также добавьте
`--ignore-workspace`.

Ошибка установки возвращает ненулевой exit code и сохраняет проект.
После исправления registry/зависимостей повторите `pnpm install` в каталоге
проекта. При отмене установки созданные файлы также остаются.

Токен используется в заголовке `PRIVATE-TOKEN`, не входит в URL, HBS-контекст,
логи и окружение дочерней установки. Поэтому `.npmrc` шаблона не должен
рассчитывать на `GL_TOKEN`: для registry используйте отдельную переменную.
Ответы GitLab и транспортные ошибки не включаются в диагностику даже с debug;
HTTP-статус сохраняется. Redirect не выполняется.

Лимиты: архив 50 МиБ, распакованный tar 100 МиБ, 10000 записей, скачивание
60 секунд. Архивы со ссылками, traversal, непереносимыми Windows-именами или
повторяющимися путями отклоняются; `.git` и `node_modules` в файлах шаблона
запрещены. Коллизии после удаления `.hbs` проверяются без учёта регистра.
Шаблоны и package scripts — доверенный код команды, а не sandbox.
