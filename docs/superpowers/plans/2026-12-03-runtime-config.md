# План runtime-конфигурации

**Цель:** одна сборка с публичными env запуска, включая remotes без HTML.
**Дизайн:** [runtime-config](../specs/2026-12-03-runtime-config-design.md).
**Стек:** существующие Bun, Zod, Elysia, Rsbuild/Rspack; новых зависимостей нет.

## Ограничения

Core не меняется. Env values не попадают в build. Существующий PUBLIC_* контракт
сохраняется. Русские ошибки без значений. Windows-совместимые пути и процессы.

## Порядок

- [x] Тесты RED: CLI карта, серверный endpoint, клиентские загрузки.
- [x] Реализация: server schema/types → CLI → Rsbuild settings → Elysia route;
      клиент loadRuntimeConfig с адресом от Rspack publicPath и явным URL.
- [x] Unit GREEN и integration: dev/preview/перенесённый standalone,
      отсутствие значений в артефактах, ошибки без env values.
- [x] Chromium: host + вложенные remotes без HTML, разные env из одной сборки,
      deployment prefix и proxy, cross-origin и явный URL.
- [x] Code-simplifier и финальный craftsmanship review, полный pnpm check.
- [x] Документация, STATUS и финальный diff; без commit/push.

## Особое внимание

Отсутствующее env отличается от пустого. Ошибка загрузки не отравляет кеш.
Конфиги приложений не смешиваются. HTML/ошибки backend не принимаются за JSON.
CORS/CSP действуют на новый endpoint; пользовательский одноимённый маршрут
не должен незаметно заменять встроенный.

## Итоги ревью

Независимый reviewer воспроизвёл конфликт пути со слешем при loose routing
Elysia. Регрессионный тест RED→GREEN; исправление сохраняет strictPath. Дополнительно
воспроизведено смещение endpoint при prefix всего экземпляра Elysia: runtimeConfig
явно отклоняет эту комбинацию с указанием app.group/basePath. Core не меняется.

Полный `TURBO_FORCE=true pnpm check`: 28/28 задач без кеша, 186 unit,
85 integration/compatibility, 27 Chromium, 8 tarballs. Windows CI и Kubernetes
не запускались. Итоговый diff проверен; commit/push не выполнялись.
