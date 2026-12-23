# @micro-chef/app-params

Чтение параметров из GitLab через Repository Files API без клонирования.
Задайте в окружении `GL_TOKEN` с правом чтения репозитория.
Передавайте только доверенный HTTPS-адрес GitLab, поскольку туда уходит токен.

```ts
import { loadAppParams } from "@micro-chef/app-params";

const { bff, front, other, project } = await loadAppParams({
  repository: "https://gitlab.example.com/team/app-params",
  branch: "develop",
  mode: "demo",
  project: "site",
});
```

Если задана `CHEF_APP_PARAMS_REPOSITORY`, можно вызвать `loadAppParams()`.
Явный `repository` имеет приоритет. Ветка по умолчанию — `develop`.

Обязателен только `_front/application.yml`. С `mode` поверх него применяется
`_front/application-{mode}.yml`. С `project` отдельно читаются
`_front/{project}/{project}.yml` и при наличии режима
`_front/{project}/{project}-{mode}.yml`. Отсутствие базового файла проекта
не мешает прочитать файл режима. Для необязательных файлов пропускается только HTTP 404.

При сбое чтения GitLab трансформер передаёт CLI публичную ошибку `ChefError`.
В сообщении видны путь файла, выбранная ветка и HTTP-статус, если он получен.
При переходе на `develop` также видна исходная ветка. Ошибка 404 самого
`application.yml` не переключает ветку. Токен и тело ответа не выводятся.

Объекты объединяются рекурсивно. Массивы, скаляры и `null` заменяют прежнее
значение целиком. Ключи верхнего уровня общих параметров сохраняют имена
и регистр. В `bff` попадают `BFF_*`, в `front` — `UI_*`, в `other` — всё
остальное, включая корень YAML целиком, если это не объект.
Поле `project` содержит данные проекта без группировки или `{}`, если
проект не указан или оба файла отсутствуют. У `other` и `project` тип
`unknown`, проверяйте их структуру перед использованием.

## Текущий проект

В обработчике команды или хука Chef передайте контекст целиком.

```ts
import { loadAppParamsForCurrentProject } from "@micro-chef/app-params";

const params = await loadAppParamsForCurrentProject(ctx);
```

Функция использует `ctx.root` как каталог Git, `ctx.mode` без преобразований
и имя проекта `${ctx.app.scope}-${ctx.app.name}`. Например, для `team`, `site`
и режима `demo` читаются `_front/team-site/team-site.yml` и
`_front/team-site/team-site-demo.yml`. Адрес берётся из
`CHEF_APP_PARAMS_REPOSITORY` или поля `repository` в переданном объекте.

Для определения ветки используется `simple-git` из зависимостей проекта.
Если он отсутствует, функция вызывает `git branch --show-current` напрямую.
В detached HEAD выбирается `develop`. Ошибка запуска Git прерывает загрузку.

Обе функции проверяют наличие ветки, отличной от `develop`, через GitLab
Branches API. Если GitLab вернул 404 на запрос ветки, все файлы читаются
из `develop`. Ошибка доступа или отсутствие файла в существующей ветке
не переключают ветку.
