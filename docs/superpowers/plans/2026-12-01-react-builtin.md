# Встроенный React

Уточнение пользователя: сборочный React-плагин должен быть внутри Micro Chef, без подключения в проекте.

- [x] Регрессионный тест базового backend: без пользовательского configure подключается rsbuild:react; подтверждено падение до исправления.
- [x] Перенести dependency в plugin-rsbuild, лениво подключать pluginReact в mapped config, убрать ручную настройку из примеров.
- [x] Обновить AGENTS, дизайн, README, REFACTOR и package smoke (TSX consumer без прямой зависимости от plugin-react).
- [x] Полный pnpm check и актуальный STATUS.
- [x] Frozen install и ревью.

Shared остаётся явным, runtime react/react-dom принадлежат приложению. Core не меняется.
