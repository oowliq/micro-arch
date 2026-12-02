# План: target для конфигурации сборки

> Исполнение: superpowers:executing-plans, в текущей сессии.

**Цель:** выбирать standalone/kubernetes независимо от mode и трансформировать
backend-адреса при сборке.
**Архитектура:** глобальная опция Commander; CLI владеет ChefTarget и расширенным
ChefConfigContext; фабрика, env loader и трансформеры получают одинаковый target.
Сервер сохраняет готовые настройки существующим механизмом.
**Стек:** TypeScript, Commander 15.1.0, Bun, pnpm/Turborepo.
**Дизайн:** [build-target-design](../specs/2026-12-02-build-target-design.md).

## Ограничения

Русские сообщения/help; default standalone; никаких Kubernetes-зависимостей Core.
Сохранить текущие правки STATUS о Bun lint. Не менять runtime-протокол и toolchain.
Windows x64 остаётся обязательной платформой; без CI не считать проверенной.

## Фокус ревью

- Отсутствующий target даёт standalone, mode staging сохраняется.
- Неверный, пустой, повторный target отклоняется до выполнения конфига.
- Help/version обходят проект, проектная справка получает target.
- Опция стороннего плагина не перехватывает глобальный target.
- Preview и перенесённый standalone используют backend-адреса build.

## Задача 1: Контракт и CLI

Файлы: packages/cli/src/application/{bootstrap,help,localization,run}.ts,
configuration/{types,environment}.ts, src/index.ts; packages/core/src/commands.ts.
Проверки: CLI bootstrap/config-transform, core command-policy,
tests/integration/target.test.ts и scripts/verify-package.ts.

- [x] Добавить падающие проверки target/default/ошибок и контекста.
- [x] Реализовать ChefTarget/ChefConfigContext, Commander choices/default,
      передачу target и русскую справку; обновить типизированные fixtures.
- [x] Проверить тесты и публичные типы из упакованного CLI.

## Задача 2: Сборка и завершение

Файлы: tests/integration/config-transform.test.ts, README.md,
docs/{CONFIGURATION,SERVER,STATUS}.md и актуальный дизайн.

- [x] Расширить интеграцию: разные target одного mode дают разные backend-пути;
      preview с другим target и перенесённый standalone используют snapshot build.
- [x] Обновить примеры и контракт документации.
- [x] Выполнить отдельный code-simplifier, craftsmanship review, pnpm check и diff review.
- [x] Зафиксировать результаты в STATUS; коммит — только по отдельному запросу.
