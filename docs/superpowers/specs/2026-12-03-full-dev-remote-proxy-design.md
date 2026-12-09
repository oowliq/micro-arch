# Полный прокси приложений в dev

> Расширение 2026-12-09: помимо объявленных remotes dev автоматически
> регистрирует зависимости из загружаемых манифестов.
> [Приоритетное уточнение](2026-12-09-lazy-remote-discovery-design.md).

Пользователь уточнил: одного объявления remote достаточно для локальной работы
его ресурсов, API и прочих серверных маршрутов. Существующие root-relative
запросы к пути remote должны работать. Передача токенов/cookies в API-запросах
на тестовый стенд явно разрешена пользователем для dev.

## Решение

В `chef dev` каждый объявленный remote получает существующий серверный proxy
автоматически. `appUrl` использует `/__chef/apps/<name>/server/`, assets —
отдельный readonly `/__chef/apps/<name>/assets/`.

Дополнительно dev публикует путь каталога upstream manifest на локальном origin:
`/demo-layout/api/events` → `<devOrigin>/demo-layout/api/events`.
Для manifest в корне другого origin используется `/<scope-name>` вместо `/`,
чтобы remote не захватил всё приложение. Полный абсолютный entry сохраняет
приоритет над devOrigin. Произвольные необъявленные пути не проксируются.

Поддерживаются методы HTTP, тело, query, статусы, streaming и WebSocket через
существующий backend transport. Credentials в dev по умолчанию передаются;
`serverProxy.credentials: false` явно отключает их. Readonly asset transport
не меняет фильтрацию credentials. Location/Cookie Path/Domain не переписываются.

Публичные пути remote независимы от basePath host; внутренние служебные proxy
пути по-прежнему находятся под ним. Пользовательские Elysia handlers и явные
backends имеют приоритет над автоматическими публичными маршрутами. Среди
пересекающихся remote paths побеждает наиболее длинный; одинаковые публичные
пути разных remotes и пересечение с непустым basePath host — ошибка до listen.

Обычный build не меняется. `build --proxy-remotes` сохраняет прежний opt-in
serverProxy и отсутствие credentials по умолчанию. Не требуется получать
chef.config или список backends с удалённого сервера: proxy направляет запрос
на опубликованный сервер remote, который сам обслуживает свои backends.

## Рассмотренные варианты

- Ручные backends/serverProxy у каждого remote оставляют проблему пользователя.
- Только автоматический appUrl не исправляет существующий `/demo-layout/api`.
- Выбраны существующий server transport и публичный маршрут remote: один источник
  upstream, без второго proxy engine или proxy всего devOrigin.

## Проверки

RED→GREEN: строковый remote с devOrigin, обычный POST URL и appUrl, credentials,
WebSocket, backend override, границы путей, конфликт public paths, корневой entry,
неизменность build. Затем code-simplifier, types/lint и полный pnpm check.
Примеры нейтральные, assets/ не изменяется.
