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

Объекты объединяются рекурсивно. Массивы, скаляры и `null` заменяют прежнее
значение целиком. Ключи верхнего уровня общих параметров сохраняют имена
и регистр. В `bff` попадают `BFF_*`, в `front` — `UI_*`, в `other` — всё
остальное, включая корень YAML целиком, если это не объект.
Поле `project` содержит данные проекта без группировки или `{}`, если
проект не указан или оба файла отсутствуют. У `other` и `project` тип
`unknown`, проверяйте их структуру перед использованием.
