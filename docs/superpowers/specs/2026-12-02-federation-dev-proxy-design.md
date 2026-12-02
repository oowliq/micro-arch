# Прокси микрофронтов в локальной разработке

Статус: одобрен пользователем 2026-12-02; реализация и проверки описаны в STATUS.md.

## Задача

При `chef dev` подключаемые микрофронты должны загружаться через origin
локального приложения. Сейчас относительные entry попадают на локальный
сервер без маршрута к remote, а абсолютные требуют CORS у remote.
`typesOrigin` влияет только на получение деклараций.

Пользователь определил правило: можно задать общий origin; если конкретный
микрофронт задаёт собственный origin, используется он.

## Публичный контракт

```ts
federation: {
  devOrigin: "https://apps.example.com",
  remotes: [
    "@admin/catalog",
    { name: "@admin/reports", entry: "/custom/reports/mf-manifest.json" },
    { name: "@admin/profile", entry: "http://localhost:3002/mf-manifest.json" },
  ],
}
```

Имя параметра — `devOrigin`. Формат и нормализация совпадают
с `typesOrigin`: HTTP(S) origin без пути, query, fragment и credentials.
Отдельное поле origin у remote не требуется: оно уже выражается абсолютным entry.

- Строковое имя разрешается в `/scope-name/mf-manifest.json` на devOrigin.
- Entry от `/` разрешается на devOrigin с сохранением пути и query.
- Абсолютный entry используется как upstream целиком, независимо от devOrigin.
- В dev браузер получает локальный URL, например `/__chef/remotes/scope-name/mf-manifest.json`.
  При построении сегмента из `@scope/name` удаляется `@`, а `/` заменяется на `-`.
  Совпадающие пути разных remotes отклоняются с ошибкой.
  Проксируются manifest, remoteEntry, JS, CSS и остальные ресурсы сборки.
  Разные remote с одинаковыми именами файлов не конфликтуют.
- Для относительного entry без devOrigin нужна понятная ошибка настройки,
  а не последующая ошибка загрузки manifest в браузере.
- Для типов во время dev адрес upstream определяется тем же правилом.
  Явный typesOrigin сохраняет приоритет для относительных entry; иначе
  используется devOrigin. `chef types` и build сохраняют прежний контракт
  typesOrigin. Политика автоматического отключения типов не меняется.
- Обычный build сохраняет исходные entry. Расширение `build --proxy-remotes`
  записывает маршруты в standalone production; preview читает их из сборки.
  Backends не меняются. См. [контракт build-прокси](2026-12-02-build-remote-proxy-design.md).

## Подходы

Выбран автоматический прокси из federation.remotes:
список зависимостей уже есть, отдельная ручная таблица маршрутов дублировала бы
его. Использовать typesOrigin для runtime не предлагается: он уже имеет
независимое назначение. Ручной backends-прокси остаётся существующим механизмом,
но не решает автоматически подмену абсолютных browser entry и коллизии путей.

## Границы и реализация

CLI владеет схемой; MF-плагин — разрешением entry и подготовкой dev-маршрутов.
Потоковый HTTP-обработчик подключается через Rsbuild server.setup к существующему dev-серверу. Core не получает
зависимостей от federation. Setup остаётся синхронным и без сетевых запросов.

Стандартный `assetPrefix: "auto"` позволяет загружать ресурсы через прокси.
По уточнению пользователя от 2026-12-02 manifest передаётся без проверки
или изменения publicPath/getPublicPath. Другие значения и отсутствие этих
полей допустимы; заданные remote адреса могут вести напрямую на другой origin.
Manifest передаётся потоком с исходным кодированием, как остальные ресурсы.
Переписывание manifest и произвольного JavaScript не входит в контракт.

Прокси ограничен настроенными remote; URL запроса не выбирает произвольный
upstream. Сохраняются query, статусы и корректные representation headers.
Недоступный upstream даёт 502/504 и русскую диагностику с именем remote без
дампа адресов/секретов. Redirect не должен незаметно отправлять браузер
на upstream в обход локального прокси.

Браузерный тест выявил запросы lazy compilation к `/_rspack/lazy/trigger`
на host вместо remote. Поэтому MF-плагин отключает dev.lazyCompilation для
приложений с exposes; host без exposes сохраняет прежнюю настройку. Это решение
исполнителя по результатам воспроизведения: динамические чанки компилируются
заранее, сохраняя асинхронную загрузку. Пользовательское повторное включение
требует собственной маршрутизации. Cookies/Authorization host не пересылаются,
Set-Cookie upstream не применяется к локальному origin. Проксируются только
объявленные remotes, без обнаружения транзитивных зависимостей.

Сквозной remote HMR/WebSocket остаётся вне существующих гарантий проекта;
локальный HMR host должен продолжать работать. Изменения remote можно
проверять перезагрузкой host. Прокси не запускает процессы remote и не делает
недоступный для CLI стенд доступным.

## Проверки

Нужны реальные browser requests без CORS у remote: строковое имя и custom path
через общий origin, абсолютный entry на другом сервере, два remote из корня
разных серверов, CSS и динамический JS. Все запросы ресурсов этих remote должны
идти через origin host. Дополнительно: получение типов, basePath host/remote,
query, ошибки upstream, отсутствие proxy-путей в production без флага, сохранение host HMR.

После реализации — отдельное упрощение, craftsmanship/diff review и pnpm check.
Windows считается проверенной только после Windows CI.

## Основание

Проверены текущие remotes.ts/types.ts/plugin.ts MF-плагина, Elysia dev/backends,
передача ServerDevelopmentInput и существующие browser fixtures.
Документация MF 2.9.4 получена через Context7:
[manifest specification](https://github.com/module-federation/core/blob/v2.9.4/arch-doc/manifest-specification.md),
[getPublicPath](https://github.com/module-federation/core/blob/v2.9.4/apps/website-new/docs/en/configure/getpublicpath.mdx).
