# Scoped federation

> Изменение 2026-12-09: пользователь выбрал постоянную прежнюю нормализацию
> `scope_name` вместо описанного ниже hex-кодирования. Коллизии имён
> приложения и remotes — явная ошибка. Scoped-импорты и URL не меняются.
> [Актуальный контракт](2026-12-09-legacy-container-names-design.md).

Согласовано пользователем: обязательные `app.scope` и `app.name` образуют публичное имя `@scope/name`. Remotes — массив имён либо объектов с обязательным `name` и необязательным `entry`. Имя разрешается в `/scope-name/mf-manifest.json` на текущем origin; entry переопределяет полный путь к manifest или абсолютный HTTP(S) URL. Уточнение пользователя: собственный basePath по умолчанию пустой (корень), префикс задаётся явно и нормализуется без trailing slash. Имена remotes сохраняют соглашение `/scope-name/mf-manifest.json`; для такого размещения remote явно задаёт basePath, а для размещения в корне другого origin используется объект с entry.

Уточнение 2026-12-02: автоматически формируемые пути используют `scope-name`: `@`
удаляется, `/` между scope и name заменяется на `-`. Это относится к manifest,
получению типов и dev-прокси. Явные entry/basePath и scoped-импорты сохраняются.

## Подход

Выбран детерминированный URL по имени с точечным override. Реестр discovery потребовал бы отдельного сервиса; ручные URL для каждого remote противоречат требованию подключения по имени. Импорты: `@admin/widgets/mount` для expose `./mount`.

## Решения реализации

Scope и name — строчные ASCII буквы, цифры, дефис и underscore; начало — буква или цифра. Запрещены дубликаты remotes и относительные к текущей странице entry. Внутреннее имя контейнера кодируется без коллизий в допустимый JS identifier; публичные импорты сохраняют `@scope/name`. Это необходимо для native script externals MF. `output.assetPrefix` сохраняет явное переопределение; basePath задаёт server.base; нативный override через rsbuild.configure сохраняется. Ни registry, ни deployment proxy CLI не создаёт. Версии Rsbuild 2.3.6 и MF 2.9.4 сохраняются.

## Проверенные детали интеграции

`basePath` задаёт путь приложения (по умолчанию корень), а `dev.assetPrefix` и `output.assetPrefix` остаются `auto`. HTML publicPath отдельно привязан к server.base: начальные JS/CSS не зависят от URL страницы. Менять runtime publicPath на root-relative нельзя — это ломает absolute remote entry: чанки запрашиваются у host. В dev upstream MF по умолчанию делает assetPrefix=true, обходя общий origin; явное auto предотвращает эту подмену. Native имя контейнера — `chef_` и UTF-8 hex публичного имени; alias остаётся scoped. HMR WebSocket через deployment proxy отдельно не настраивается и сквозной remote HMR не обещается.

Manifest entry должен иметь путь с расширением `.json` (query string допустим). MF 2.9.4 определяет по нему тип ресурса; endpoints без расширения и `.JSON` отклоняются при проверке конфигурации.
