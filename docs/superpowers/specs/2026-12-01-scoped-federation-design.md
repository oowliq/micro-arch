# Scoped federation

Согласовано пользователем: обязательные `app.scope` и `app.name` образуют публичное имя `@scope/name`. Remotes — массив имён либо объектов `{ name, entry }`. Имя разрешается в `/scope/name/mf-manifest.json` на текущем origin; entry переопределяет полный путь к manifest или абсолютный HTTP(S) URL. Собственный base по умолчанию `/scope/name/` в dev и preview; production размещает dist под тем же путём через внешний сервер.

## Подход

Выбран детерминированный URL по имени с точечным override. Реестр discovery потребовал бы отдельного сервиса; ручные URL для каждого remote противоречат требованию подключения по имени. Импорты: `@admin/contracts/mount` для expose `./mount`.

## Решения реализации

Scope и name — строчные ASCII буквы, цифры, дефис и underscore; начало — буква или цифра. Запрещены дубликаты remotes и относительные к текущей странице entry. Внутреннее имя контейнера кодируется без коллизий в допустимый JS identifier; публичные импорты сохраняют `@scope/name`. Это необходимо для native script externals MF. `output.assetPrefix` сохраняет явное переопределение; server.base можно изменить через существующий rsbuild.configure. Ни registry, ни deployment proxy CLI не создаёт. Версии Rsbuild 2.3.6 и MF 2.9.4 сохраняются.

## Проверенные детали интеграции

`server.base` задаёт путь приложения, а `dev.assetPrefix` и `output.assetPrefix` остаются `auto`. Root-relative production publicPath ломает absolute remote entry: чанки запрашиваются у host. В dev upstream MF по умолчанию делает assetPrefix=true, обходя общий origin; явное auto предотвращает эту подмену. Native имя контейнера — `arch_` и UTF-8 hex публичного имени; alias остаётся scoped. HMR WebSocket через deployment proxy отдельно не настраивается и сквозной remote HMR не обещается.

Manifest entry должен иметь путь с расширением `.json` (query string допустим). MF 2.9.4 определяет по нему тип ресурса; endpoints без расширения и `.JSON` отклоняются при проверке конфигурации.
