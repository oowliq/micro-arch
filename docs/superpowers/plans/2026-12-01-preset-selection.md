# Выбор пресета — план

Исполнение: superpowers:executing-plans, текущая сессия. Дизайн: ../specs/2026-12-01-preset-selection-design.md.

- [x] Добавить падающие проверки preset/default/empty/removed serverPlugin.
- [x] Ввести ограниченный ExtensionExecutor после setup, сделать createRsbuildPlugin() самостоятельной фабрикой; проверить отсутствие утечки registry и CLI overrides.
- [x] Реализовать ArchPreset, createDefaultPreset/resolveProjectPlugins, schema и AST-проекцию.
- [x] Проверить общий plugin graph, lazy команды, явный сервер через preset и отдельный plugins, standalone и упаковку.
- [x] Выполнить code-simplifier, независимое ревью и полный pnpm check; обновить документы/STATUS и финальный diff.

## Результат

Новые проверки preset и execution API воспроизвели отсутствие функциональности до реализации и проходят после неё. Targeted integration проверила команды/overrides через пользовательский пресет. После code-simplifier и независимого ревью полный pnpm check прошёл без кеша: 21/21 задач, 95 unit/integration, 10 Chromium, 6 tarballs. Пресеты-фабрики вызываются в config и возвращают массив; дополнительный lifecycle не введён. Windows CI и commit/push не выполнялись.
