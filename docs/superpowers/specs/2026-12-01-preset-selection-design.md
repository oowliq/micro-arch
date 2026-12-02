# Выбор пресета

> Уточнение 2026-12-02: выбор пресета и композиция заменены на один `preset`
> и наследование `extends`; актуальный [контракт](2026-12-02-single-preset-design.md).

Пользователь утвердил: убрать serverPlugin, выбирать preset через chef.config.ts. Пользовательский пресет полностью заменяет стандартный; plugins дополняет выбранный пресет. Сервер определяется только зарегистрированными плагинами.

Решение исполнителя: ChefPreset — readonly массив ChefPlugin. preset отсутствует — создаётся стандартный набор Rsbuild/Elysia/MF с учётом federation:false; preset:[] — явный пустой набор. Порядок входа в общий граф: preset, затем plugins. Все проверки id/apiVersion/requires/циклов/команд сохраняются. createDefaultPreset экспортируется CLI для явной композиции. Пресеты-фабрики вызываются пользователем при построении конфига; сам CLI принимает уже готовый массив, без вложенных пресетов или второго lifecycle.

createRsbuildPlugin() не требует внутреннего Registry. PluginAPI.extensions.apply выполняет зарегистрированные contributors только после seal; этот ограниченный контракт ExtensionExecutor не раскрывает commands/hooks реестра. Rsbuild получает executor в setup-замыкании, а overrides — из options handler. Core остаётся независимым от HTTP/сборщика. Callback-контексты не раскрывают executor и внутренние overrides.

serverPlugin удаляется из схемы/типов, старый ключ отклоняется. preset и plugins не попадают в замороженный resolved config и удаляются из явного standalone-конфига вместе с build-only bindings. server.configure сохраняет настройки Elysia, но не выбирает сервер. Дублированный или отсутствующий серверный provider остаётся ошибкой при серверной/сборочной команде.

Проверки: default/custom/empty preset, дополнительные plugins и общий граф; lazy help; параметры команд пользовательского пресета и CLI override invariants; dev/preview/standalone Elysia из явного пресета; типы установленного consumer; pnpm check, refinement и review. Windows требует CI. Существующий diff сохраняется; commit/push не запрошены.
