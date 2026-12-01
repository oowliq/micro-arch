# Micro Arch MVP Implementation Plan

> Исторический документ исходного MVP. Актуальная структура из четырёх пакетов, Zod/Commander и инструменты описаны в docs/REFACTOR.md и README.md.
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Реализовать расширяемый CLI Micro Arch с build/dev/preview на Rsbuild и Module Federation 2.

**Architecture:** Core управляет регистрацией и выполнением команд без знания backend. Facade владеет полной схемой и стандартным пресетом. Rsbuild и federation подключаются через отдельные плагины и типизированную точку расширения.

**Tech Stack:** TypeScript, Bun, pnpm workspace, Rsbuild, официальный @module-federation/rsbuild-plugin. Версии фиксируются после проверки совместимости.

**Spec:** [Утверждённый дизайн](../specs/2026-12-01-micro-arch-design.md).

## Global Constraints

- Единственный lockfile — pnpm-lock.yaml; Bun запускает CLI и тесты.
- Core не зависит от backend/facade/CLI parser. Полная схема — в facade.
- apiVersion=1; стандартные id arch:rsbuild и arch:federation.
- Defaults: entry=./src/index.ts, port=3000, host=localhost, dir=dist, assetPrefix=auto, shared={}.
- mode: development для dev; production для build/preview. Для сторонних команд предлагается production, если нет --mode; закрепить в справке.
- Env публикуются только с префиксом PUBLIC_. Preview не выполняет build.
- Ресурсы освобождаются LIFO; timeout завершения 5 секунд. Exit codes: 0/1/2/130/143 согласно дизайну.
- Код ниже — целевые сигнатуры и проверки, не готовая реализация. Команды проверок станут доступны после task 1.
- Git сейчас отсутствует. При начале реализации создать репозиторий с master, если он ещё отсутствует; не менять существующую ветку. Коммиты по завершении проверенных задач, Conventional Commits; без push/publish.

## Review Focus

1. Пути с пробелами и root, отличающийся от cwd: config/entry/output должны разрешаться от root — task 4.
2. Повторный сигнал во время shutdown: процесс завершается, порт освобождён — task 5/7.
3. Callback конфигурации удаляет MF или меняет CLI port: явная ошибка до запуска — task 6.
4. Установленный tarball вне workspace: bin и declarations работают без ссылок на исходники monorepo — task 9.
5. Секретный env и custom mode: секрет отсутствует в bundle, PUBLIC_ значение соответствует mode — task 6.

## Карта файлов

- packages/core/src/{plugin,commands,extensions,hooks,session,config-loader,errors,index}.ts — публичные контракты и ядро.
- packages/cli/src/{bootstrap,options,help,signals,run,index}.ts — CLI без backend.
- packages/rsbuild/src/{plugin,extension,config,backend,index}.ts и commands/{build,dev,preview}.ts — backend и команды.
- packages/federation/src/{plugin,config,index}.ts — MF contributor.
- packages/micro-arch/src/{bin,config,preset,index}.ts — composition root и пользовательский API.
- packages/_/tests/_.test.ts — unit и contract tests рядом с владельцем.
- tests/integration/, tests/fixtures/, examples/{host,remote,command-plugin}/ — интеграция и пользовательские примеры.
- scripts/{build-packages,verify-package}.ts — сборка и проверка пакетов.

Public exports только через index или явно объявленные subpaths. Каждый пакет получает package.json/tsconfig.json; facade публикует bin arch. Формат вывода ESM, JS и .d.ts; зависимости backend остаются внешними, чтобы не сломать native packages/lazy import. Не импортировать backend implementation из верхнеуровневых index.ts.

## Task 1: Подтвердить совместимость и настроить workspace

**Files:** package.json, pnpm-workspace.yaml, pnpm-lock.yaml, tsconfig.json, .gitignore, packages/_/package.json, packages/_/tsconfig.json, tests/compat/rsbuild-mf.test.ts, scripts/build-packages.ts.

**Interfaces:** общий script typecheck; build:packages; Bun test runner. Backend-зависимости устанавливаются в владеющие пакеты. build:packages выпускает JS и declarations без bundling backend.

- [x] Проверить актуальные версии/API через Context7 для Bun, pnpm, Rsbuild/MF; записать выбранные версии и поддерживаемую платформу в STATUS. Не угадывать совместимость.
- [x] Создать pnpm workspace и минимальную инфраструктуру теста, исключить dist/node_modules/временные fixture outputs из Git.
- [x] Написать проверку реального createRsbuild под Bun: build простого MF producer создаёт manifest и assets; dev/preview запускаются и закрываются. Не делать это через будущий Arch API.
- [x] Запустить `bun test tests/compat`; при несовместимости остановить зависимые задачи и записать воспроизводимый сбой. Не заменять runtime без согласования.
- [x] Зафиксировать версии, добавить scripts `typecheck`, `build:packages`, `test:unit`, `test:integration`, `test:browser`, `verify:package`; scripts должны вызывать реальные пути по мере появления соответствующих задач, а не возвращать фиктивный успех.
- [x] Проверить `pnpm install --frozen-lockfile`, compatibility test и `pnpm typecheck`. Коммит `chore: establish verified toolchain`.

## Task 2: Контракты и регистрация плагинов

**Files:** packages/core/src/{plugin,commands,extensions,hooks,errors,index}.ts; packages/core/tests/{plugin,commands,extensions}.test.ts.

**Interfaces:** `definePlugin(plugin: ArchPlugin): ArchPlugin`; `resolvePlugins(plugins: readonly ArchPlugin[]): readonly ArchPlugin[]`; `createRegistry(): Registry`. Registry предоставляет commands.register, extensions.contribute и hooks.register; `seal(): void` закрывает регистрацию. `ExtensionPoint<T>` имеет стабильный строковый id и phantom type T, без требования равенства JS object identity.

ArchPlugin содержит id, apiVersion:1, requires/before/after и синхронный setup(api). CommandDefinition содержит name, aliases?, description, options и lazy load, возвращающий модуль с run(ctx, options): Promise<void>. Тип options выводится из OptionDefinitions (boolean/string/number, default, required, description). Framework-neutral CommandContext содержит root, command, mode, app, signal, logger, onDispose; generic config — readonly T.

- [x] Написать failing tests: зависимости сортируются стабильно; missing dependency/cycle/дубликат id/неподдерживаемая версия отклоняются до первого setup; отсутствующий before/after target игнорируется.
- [x] Запустить `bun test packages/core/tests/plugin.test.ts`, подтвердить отказ из-за отсутствующей реализации.
- [x] Реализовать граф, metadata validation и definePlugin; отдельные ошибки с plugin id и путём цикла.
- [x] Добавить failing tests registry: одинаковые name/alias запрещены с указанием владельцев, глобальные flags зарезервированы; после seal запись запрещена; contributions выполняются по порядку, без импорта backend.
- [x] Реализовать registry и типизированные extension points; зарезервированные команды может регистрировать только стандартный владелец, без runtime override.
- [x] Запустить `bun test packages/core/tests` и `pnpm typecheck`; проверить type fixtures вывода options. Коммит `feat(core): add plugin and command registries`.

## Task 3: Сессия команды и освобождение ресурсов

**Files:** packages/core/src/session.ts, hooks.ts, errors.ts; packages/core/tests/session.test.ts.

**Interfaces:** `createSession<T>(input: SessionInput<T>): Session<T>`; session.context, `execute(handler: CommandHandler): Promise<void>`, `dispose(): Promise<void>`. SessionInput передаёт resolved config, signal, logger и hooks. Hook names: beforeCommand, afterCommand, onCommandError.

- [x] Написать failing tests: before → handler → after → LIFO cleanup; при ошибке before/handler/after выполняются error hooks и весь cleanup; primary error сохраняется; dispose дважды не вызывает callback повторно.
- [x] Запустить `bun test packages/core/tests/session.test.ts`, подтвердить failing assertions/отсутствие API.
- [x] Реализовать session и error aggregation; не обращаться к process.exit/signals. Отклонить позднюю регистрацию disposer после полного dispose.
- [x] Проверить abort до handler и ошибку одного disposer: остальные всё равно вызываются. Запустить suite и typecheck. Коммит `feat(core): manage command lifecycle`.

## Task 4: Загрузка и разрешение arch.config.ts

**Files:** packages/core/src/config-loader.ts; packages/micro-arch/src/{config,preset,index}.ts; packages/{rsbuild,federation}/src/config.ts; packages/micro-arch/tests/config.test.ts; tests/fixtures/config/*.

**Interfaces:** core `ConfigLoader<TInput,TResolved>` с `load(path, context): Promise<TInput>` и внедрённым `resolve(input, overrides, context): TResolved`. Facade: `defineConfig(config: ArchConfigExport): ArchConfigExport`, `resolveArchConfig(input: ArchConfig, overrides: CliOverrides, context: ConfigContext): ResolvedArchConfig`, `createDefaultPreset(config): readonly ArchPlugin[]`. ConfigContext={root,command,mode}; export — объект либо async factory.

- [x] Написать failing tests точных defaults, CLI precedence, undefined, замены массивов, federation=false, неизвестных полей, обязательного имени и ошибки с путём поля.
- [x] Запустить `bun test packages/micro-arch/tests/config.test.ts`.
- [x] Реализовать TS loading через Bun и статическую композицию схем facade. Валидировать исходные поля до setup, CLI overrides после parsing. Factory вызывается один раз.
- [x] Добавить fixture с пробелами в пути, --root вне cwd и --config в подкаталоге: entry/output остаются относительно root. Не искать конфиг в родителях.
- [x] Проверить неизменяемость resolved data, не замораживая произвольное состояние сторонних plugin instances. Plugin metadata хранить отдельно от resolved config, передаваемого команде.
- [x] Запустить config suite и typecheck. Коммит `feat(config): resolve typed project configuration`.

## Task 5: CLI и сторонняя команда без сборщика

**Files:** packages/cli/src/{bootstrap,options,help,signals,run,index}.ts; packages/micro-arch/src/bin.ts; packages/cli/tests/options.test.ts; tests/integration/cli.test.ts; examples/command-plugin/{plugin,command}.ts.

**Interfaces:** `runCli(argv: readonly string[], services: CliServices): Promise<number>`. CliServices передаёт version, loader/resolver, preset и logger. `parseCommandOptions(argv, definitions): ParsedOptions`. Bin связывает facade и CLI, задаёт exit status; signals adapter передаёт AbortSignal с причиной завершения.

- [x] Написать failing subprocess tests: --help/--version из пустой папки дают 0 без config import; help --project и diagnostics --help видят плагин без handler import; diagnostics выполняется без Rsbuild import.
- [x] Написать parser tests: неизвестная команда/flag, пропущенное значение, неверное число/boolean и конфликт alias дают usage error; --debug распознаётся глобально; help/--project — встроенный routing, не пользовательская команда.
- [x] Запустить CLI unit/integration tests и подтвердить отказ.
- [x] Реализовать двухфазный parsing, immutable command options, lazy handler и error formatting. Зарезервировать все глобальные flags, включая --debug; не печатать config/env целиком.
- [x] Добавить subprocess tests SIGINT=130/SIGTERM=143, второй сигнал и timeout 5 секунд; корректный код при cleanup failure=1, config error=2.
- [x] Выполнить `bun test packages/cli/tests tests/integration/cli.test.ts` и typecheck. Коммит `feat(cli): run extensible project commands`.

## Task 6: Композиция Rsbuild и MF2

**Files:** packages/rsbuild/src/{plugin,extension,config,backend,index}.ts; packages/federation/src/{plugin,config,index}.ts; packages/rsbuild/tests/config.test.ts; tests/integration/env.test.ts.

**Interfaces:** `rsbuildConfigPoint: ExtensionPoint<RsbuildContributor>`; contributor `(config: RsbuildConfig, context: BuildContext) => Promise<RsbuildConfig> | RsbuildConfig`. `createBackend(context: BuildContext): Promise<BackendHandle>`; handle build/startDev/preview/close. `createRsbuildPlugin(): ArchPlugin`, `createFederationPlugin(options: FederationOptions): ArchPlugin`.

BuildContext содержит resolved backend sections, root/command/mode, explicitOverrides, logger/signal и contributors. BackendConfig sections экспортируются владеющими пакетами; core не импортирует их. Пользовательский configure может мутировать draft или вернуть replacement, sync/async; undefined означает использование draft.

- [x] Написать failing tests pipeline: mapped Arch config → contributions → configure → invariants; порядок стабилен, CLI override не исчезает.
- [x] Реализовать ленивый import @rsbuild/core и MF integration внутри execution, не setup/index. Стандартный preset соединяет плагины из tasks 4/5.
- [x] Настроить manifest явно, отключить генерацию/скачивание federation types, сохранить явные exposes/remotes/shared; federation=false не импортирует MF.
- [x] Добавить tests удаления/дублирования MF и изменения имени/root/CLI port через configure: запуск отклоняется. Проверить invariants после нормализации, учитывая отложенные native hooks; не заявлять sandbox произвольных native plugins.
- [x] Написать real build env test с custom mode: PUBLIC_ попадает с ожидаемым значением, secret sentinel не встречается в assets. Проверить .env precedence выбранной версии и задокументировать в README.
- [x] Запустить `bun test packages/rsbuild/tests tests/integration/env.test.ts`, typecheck. Коммит `feat(rsbuild): compose federation build configuration`.

## Task 7: Build, dev и preview

**Files:** packages/rsbuild/src/commands/{build,dev,preview}.ts; tests/integration/{build,servers}.test.ts; tests/fixtures/app/*.

**Interfaces:** каждый модуль экспортирует `run(ctx, options): Promise<void>` согласно CommandDefinition. build options out-dir; dev port/host; preview port/host/out-dir. mode общий. createBackend из task 6 предоставляет закрытие ресурсов.

- [x] Написать failing tests build assets/manifest, отсутствие implicit build у preview, пустой/missing dist, неизвестный --out-dir для dev.
- [x] Запустить `bun test tests/integration/build.test.ts tests/integration/servers.test.ts`.
- [x] Реализовать команды через backend; dev/preview ждут abort/ошибку сервера, регистрируют disposer сразу после создания ресурса; build закрывает свои ресурсы после завершения.
- [x] Проверить запрет смены порта штатным API Rsbuild по выбранной документации; не полагаться только на предварительный port probe с race condition.
- [x] Добавить real process tests занятого порта, HTTP ответа, shutdown и повторного запуска на том же порту. Повторный сигнал во время cleanup не оставляет сервер.
- [x] Выполнить integration suite и typecheck. Коммит `feat(rsbuild): implement build dev and preview commands`.

## Task 8: Пользовательские примеры и browser smoke

**Files:** examples/{host,remote}/{package.json,arch.config.ts,src/index.ts}; examples/remote/src/mount.ts; tests/browser/federation.test.ts; tests/browser/support/servers.ts; examples/README.md.

**Interfaces:** remote exposes ./mount; host remotes remote@http://localhost:3001/mf-manifest.json; host port 3000, remote 3001. Fixture mount устанавливает DOM marker `remote-loaded`. Оба используют facade как пользовательские проекты.

- [x] Выбрать browser runner, проверить документацию и добавить как dev dependency. Написать failing browser test: запустить оба dev процесса, открыть host, дождаться remote-loaded.
- [x] Реализовать framework-neutral примеры и конкретный разрешённый CORS origin. Никакого wildcard по умолчанию в Arch.
- [x] Добавить production вариант: независимо build host/remote, запустить preview, увидеть тот же marker; проверить отсутствие failed requests и корректные chunk URLs.
- [x] Реализовать teardown серверов/браузера при падении assertion. Не ожидать сквозного HMR: изменение remote проверять через reload host.
- [x] Выполнить `pnpm test:browser`; записать фактическое окружение/результат. Коммит `test: verify host and remote in browser`.

## Task 9: Упаковка, CI и передача

**Files:** scripts/verify-package.ts, tests/package/consumer/_, .github/workflows/ci.yml, README.md, docs/STATUS.md, package.json, packages/_/package.json.

**Interfaces:** `pnpm verify:package` пакует все runtime-пакеты, устанавливает их tarballs в чистый temporary project вне workspace, проверяет bin и type imports. Без npm publish и сетевой зависимости от неопубликованных имён scope.

- [x] Добавить failing package test: pnpm install tarballs → запуск установленного arch под Bun → build fixture; typecheck отдельного потребителя defineConfig/definePlugin.
- [x] Проверить package exports/files/bin, .d.ts и отсутствие unresolved workspace:* в tarballs; поправить package build при необходимости. Проверить, что верхнеуровневые imports не загружают backend.
- [x] Настроить CI для зафиксированных версий: frozen install, typecheck, unit, integration, browser, package verification. Проверить актуальную документацию используемых Actions; не заявлять поддержку непроверенных ОС.
- [x] Выполнить `pnpm build:packages`, `pnpm typecheck`, `pnpm test:unit`, `pnpm test:integration`, `pnpm test:browser`, `pnpm verify:package` и зафиксировать реальные результаты.
- [x] Обновить README реальными setup/config/plugin примерами и docs/STATUS.md фактическими ограничениями. Коммит `chore: verify distributable cli and ci`.

## Самопроверка плана

Покрытие: граф/registries — task 2; session/hooks — task 3; config/preset — task 4; CLI/help/errors/signals — task 5; backend/env/escape hatch — task 6; три команды — task 7; реальная federation — task 8; packages/CI — task 9. Совместимость runtime проверяется первой. Все пять Review Focus имеют соответствующие проверки.

Реализовано последовательно в текущей сессии, итоговое ревью выполнено отдельным агентом. Из-за общих source/dist контрактов задачи зафиксированы группами, а не отдельными коммитами на каждый пункт. Первые коммиты: dae126d и 7f69a21; последующий fix-коммит содержит regression fixes ревью. Точные актуальные результаты и ограничения — в ../../STATUS.md.
