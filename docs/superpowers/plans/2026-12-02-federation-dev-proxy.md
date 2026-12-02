# План: dev-прокси микрофронтов

> Исполнение в текущей сессии по superpowers:executing-plans.

**Цель:** проксировать manifest и ресурсы remotes через origin host при chef dev.
**Архитектура:** MF-плагин разрешает upstream и добавляет middleware через Rsbuild server.setup; Core и серверный контракт не меняются.
**Стек:** Bun 1.4.5, Rsbuild 2.3.6, MF 2.9.4, TypeScript, Zod CLI.
**Контракт:** ../specs/2026-12-02-federation-dev-proxy-design.md, одобрен пользователем.

## Ограничения

Сохранять существующие незакоммиченные изменения; не создавать отдельный checkout без них.
Никаких локальных proxy URL в build/preview. Только настроенные upstream, GET/HEAD resources.
Документация и диагностика по-русски; не раскрывать credentials/query в ошибках.

## Проверка рисков

Одинаковые имена файлов у разных remotes; encoded path traversal; redirect в обход proxy;
передача manifest с произвольным publicPath/getPublicPath; отмена запроса/остановка сервера. Эти случаи входят в тесты middleware.

## Задача 1: адреса и прокси

Файлы: configuration/schema.ts CLI; config.ts, remotes.ts, dev-proxy.ts и plugin.ts MF;
packages/plugin-module-federation/tests/dev-proxy.test.ts; CLI config.test.ts.
Контракт: resolveDevelopmentRemotes(options) возвращает name, entry (browser), upstream (URL manifest), prefix.
createFederationProxy(remotes, logger) возвращает middleware для Rsbuild server.setup.

- [x] RED: config devOrigin и разрешение relative/absolute entry; HTTP JS/CSS/query/ошибки/redirect/manifest.
- [x] GREEN: общая origin-схема, resolver, dev-only middleware с потоковой выдачей ресурсов.
- [x] Подключить server.setup с сохранением пользовательских callbacks и remotes в production.
- [x] Выполнить unit tests, build и typecheck.

## Задача 2: браузер и типы

Файлы: MF types.ts; tests/browser/federation.test.ts; tests/integration/federation-types.test.ts.

- [x] RED→GREEN: browser без CORS, общий origin + custom path + другой origin, JS/CSS/dynamic import.
- [x] Интеграция: dev скачивает типы через devOrigin, явный typesOrigin имеет приоритет.
- [x] Проверить прежние production и HMR сценарии.

## Задача 3: завершение

- [x] Обновить README, STATUS, REFACTOR и основной дизайн.
- [x] Применить code-simplifier и финальный craftsmanship review только к изменениям задачи.
- [x] Полный pnpm check, независимое ревью и финальный diff относительно сохранённого baseline.

## Решения исполнения

Существующий feat/mvp сохраняется: содержит необходимый актуальный серверный контракт.
Коммит/push не входят в задачу. Проверки Windows требуют отдельного Windows CI.

## Результат исполнения

Config devOrigin сначала отклонялся схемой. Новые HTTP-тесты обнаружили ошибки
HEAD и подмену origin через suffix; ошибки воспроизведены и исправлены.
Browser test сначала зависал на lazy compilation trigger host, после отключения
lazy compilation у exposes проверяет динамические чанки и CSS без CORS.
Независимое ревью обнаружило замену proxy пользовательским setup и повреждение
zstd — оба воспроизведены отдельными регрессиями и устранены. Дополнительно
сохранён статус 304 вместо ошибочной классификации как redirect.

Решения исполнителя: dev.lazyCompilation отключается для exposes; proxy setup
компонуется защищённым Rsbuild-плагином после configure; ресурсы передаются
с decompress:false, включая manifest (уточнение пользователя от 2026-12-02). Цена — более ранняя
компиляция remote; host без exposes и production сохраняют прежнее поведение.
Изолированный новый checkout не создавался, чтобы сохранить необходимую
актуальную незакоммиченную реализацию server config.

Итог: pnpm check без кеша — 22/22, 140 tests, 11 Chromium, 6 tarballs.
Code-simplifier и финальный craftsmanship/diff review выполнены; открытых
замечаний ревью нет. Windows CI не выполнялся, commit/push не выполнялись.
