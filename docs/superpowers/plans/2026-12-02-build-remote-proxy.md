# План: прокси микрофронтов в build

Цель: `chef build --proxy-remotes` создаёт серверные прокси как в dev.
Контракт: [дизайн](../specs/2026-12-02-build-remote-proxy-design.md).
Исполнение в текущей сессии, без коммита и push.

- [x] Добавить integration-проверки флага, preview, перенесённого standalone
      и сохранения обычного build; увидеть отказ из-за отсутствующего флага.
- [x] В plugin-rsbuild зарегистрировать boolean option `proxy-remotes` только
      для build; передать выбор и addResourceProxy в ContributionContext.
      В prepareConfig собрать маршруты и передать их в ServerBuildSettings.
- [x] В plugin-module-federation использовать общее разрешение proxy remotes
      для dev и opt-in build; сохранить upstream только в серверных маршрутах.
- [x] В server выделить общий Fetch-обработчик из dev-прокси; оставить Node
      адаптер для dev. Подключить обработчик к production Elysia до backends.
- [x] Прогнать общий HTTP-контракт и Chromium в dev/preview, integration
      с переносом артефакта, ошибками и обычной сборкой.
- [x] Выполнить code-simplifier и финальный craftsmanship review, обновить
      README/REFACTOR/STATUS и прежний dev-дизайн, запустить pnpm check,
      проверить итоговый diff и сохранность исходного изменения STATUS.
