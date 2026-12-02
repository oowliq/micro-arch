# Пресеты конфигурации: план реализации

> Исполнение: superpowers:executing-plans, текущая feature-ветка.

**Goal:** плоские конфигурационные presets и configTransformers перед setup.
**Architecture:** CLI владеет композицией, цепочкой и схемой; Core остаётся общим.
**Tech Stack:** TypeScript, Bun, Zod, существующий серверный backend.
**Spec:** ../specs/2026-12-02-config-presets-design.md

## Ограничения

Русские сообщения; без deep merge, вложенных presets и источника значений.
Сохранить работу общего CLI и проверенный снимок backend URL.

## Review Focus

- undefined/false/[] не теряют смысл при композиции.
- Трансформер может изменить граф до любого setup; добавленные им трансформеры
  или presets не выполняются молча.
- Изменённые host/port и backends попадают в standalone.
- Серверные callback из обычного пресета остаются в production.
- Глобальная справка не импортирует проект; публичный API работает из tarballs.

## Этапы

- [x] RED→GREEN: заменить контракт и схемы; добавить явную композицию полей,
      ранние трансформеры и definePreset; мигрировать CLI/unit tests.
- [x] Мигрировать integration/examples/packaging; проверить build-time server
      settings и обработчики из пресетов; убрать старый API и ненужные Core-изменения.
- [x] Code-simplifier, craftsmanship, независимое ревью и исправления.
- [x] Обновить документы/STATUS, выполнить pnpm check и проверить diff.

Коммит/push не входят. Предыдущие изменения этого чата сохраняются либо заменяются
новым согласованным контрактом, посторонние изменения не затрагиваются.

Проверено: заключительный TURBO_FORCE=true pnpm check — 21/21, 142 теста,
10 Chromium scenarios и 6 tarballs на macOS arm64. Windows CI не запускался.
