# Прокси вложенных МФЕ — план реализации

> **For agentic workers:** использовать superpowers:executing-plans, выполнять локально.

**Goal:** Вложенные МФЕ загружаются через точку входа без изменения ingress.
**Architecture:** `/runtime` переписывает регистрации и snapshot dependencies;
серверный export обслуживает служебные пути и закрепляет feature/default.
**Tech Stack:** Bun 1.4.5, MF 2.9.4, TypeScript, Elysia, Playwright.
**Spec:** [дизайн](../specs/2026-12-10-feature-entry-proxy-design.md).

## Ограничения

Без новых options; только CHEF_DEPLOYMENT_PREFIX. Старый серверный режим сохранить.
Credentials upstream выключены. Same-origin, проверка путей, ограниченные ресурсы.
Windows/Linux не считать проверенными по macOS-прогону.

## Шаги

- [x] Воспроизвести провал вложенной цепочки при обычной маршрутизации ingress.
- [x] Добавить unit-проверки служебных путей и HTTP выбора источника; реализовать
      общий контракт адреса и расширить proxy.ts без дублирования реестра/транспорта.
- [x] Добавить runtime-плагин и экспорт пакета, тесты реальных экземпляров MF;
      обеспечить preset file URL resolution для runtimePlugins.
- [x] Проверить Chromium: дочерние runtime без плагина, preload, CSS/chunks/API,
      feature → default → feature и отсутствие прямых запросов браузера к дочкам.
- [x] Выполнить code-simplifier и финальный craftsmanship-проход; обновить
      FEATURE-PROXY, сайт, REFACTOR/STATUS и результаты проверок.
- [x] Выполнить pnpm check и просмотреть финальный diff.

## Результат

Регрессия воспроизведена до реализации (дочерняя B получает ingress 404).
Gateway HTTP-тесты сначала падали 404; после реализации проходят. Runtime
проверен реальными экземплярами ModuleFederation и Chromium. Полный pnpm check:
34/34 задач, 18 cached; 376 unit, 141 integration, 51 Chromium, 9 tarballs.
Code-simplifier и финальный craftsmanship-проход выполнены; независимое
read-only ревью блокирующих findings не выявило. Windows/Linux CI и внешнее
окружение не проверены.

Решения реализации: base64url вместо URL-encoded mount исключает зависимость
от обработки encoded slash ingress. Bun.resolveSync уже принимает file URL,
поэтому runtime resolver не менялся — добавлена регрессия для preset-ссылок.
