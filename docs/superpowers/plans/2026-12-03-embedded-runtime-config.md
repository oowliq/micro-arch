# Встроенный runtime-конфиг — план реализации

> **For agentic workers:** Use superpowers:executing-plans; выполняем в текущей сессии по согласованному запросу «делаем».

**Goal:** Убрать отдельный запрос за настройками, сохранив собственный конфиг каждого remote.
**Architecture:** RuntimeModule Rspack + серверная подготовка отмеченных JS assets в памяти.
**Tech Stack:** Bun, TypeScript, Rsbuild 2.3.6, MF 2.9.4, Elysia.
**Spec:** docs/superpowers/specs/2026-12-03-embedded-runtime-config-design.md

## Global Constraints

Русские сообщения; Core не меняется; значения env не входят в build; Windows x64.
Работа в текущей feat/mvp; исходные assets/ не затрагиваются. Без commit/push.

## Review Focus

- Remote без HTML: доступен собственный конфиг до вызова экспортов.
- Изменяемый JS не остаётся в immutable кеше.
- JSON строки не превращаются в исполняемый код.
- Перезапуск меняет значения без изменения исходного dist.
- Отсутствие env/слота/файла диагностируется до listen.

## Задача 1: Контракт и серверная подготовка

- [x] Написать и увидеть падение тестов getRuntimeConfig и подготовки JS/no-store.
- [x] Заменить browser loader синхронным API; тип настроек содержит variables и assets.
- [x] Готовить только отмеченные assets при старте, проверяя границы каталогов.
- [x] Удалить endpoint и мигрировать связанные проверки маршрутов.
- [x] Запустить unit tests затронутых пакетов.

## Задача 2: Сборщик и реальные приложения

- [x] Добавить падающий Chromium сценарий A → B с запретом запросов за конфигом.
- [x] RuntimeModule с замороженным конфигом; production слот и список JS, dev снимок env.
- [x] Мигрировать integration/browser/package consumer на getRuntimeConfig.
- [x] Проверить dev, preview, standalone, prefixes/proxy и HMR.

## Задача 3: Качество и завершение

- [x] Обновить документацию и STATUS.
- [x] Выполнить code-simplifier и финальный craftsmanship review.
- [x] Выполнить pnpm check, независимое ревью и итоговый diff review.

## Решения по ревью

- Исправлены с регрессиями RED→GREEN: inline runtime в HTML, SRI окружения,
  пропущенные расширения JS, альтернативные кавычки и коллизия маркера.
- В dev сохраняется общий no-store ресурсов сборщика: осознанное исключение
  из production-политики, зафиксированное в контракте. Цена — меньше кеширования
  статики в режиме разработки; отдельный транспорт заголовков ради dev не добавлялся.
- Source maps изменённых минифицированных runtime-файлов не пересчитываются;
  возможное смещение колонок явно описано как ограничение. Обычные чанки не меняются.
- Статический CDN и заранее сжатые файлы должны получать подготовленный JS;
  раздача сырого dist не входит в новый runtime-контракт.

## Итог проверки

TURBO_FORCE=true pnpm check: 28/28 без кеша, 199 unit, 92 integration/compatibility,
36 Chromium, 8 tarballs. Исправления ревью проверены RED→GREEN, финальный diff
прочитан. Windows CI не запускался; commit/push не выполнялись.
