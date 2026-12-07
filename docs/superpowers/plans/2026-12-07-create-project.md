# Создание проекта: план реализации

> Исполнение: superpowers:executing-plans, самостоятельно в текущем рабочем
> каталоге. Реализация явно разрешена пользователем; дополнительных согласований
> и коммитов этот план не требует.

**Goal:** создать рабочую `chef create` без конфигурации с GitLab/HBS и pnpm install.
**Architecture:** встроенная команда CLI, ленивый генератор; отдельные модули
для GitLab-архива, manifest/переменных, рендеринга, установки и координации.
**Tech Stack:** Bun, Commander, Zod, Handlebars, tar-stream, Inquirer, Execa.
**Spec:** [дизайн](../specs/2026-12-07-create-project-design.md).

## Global Constraints

- Русские сообщения; общий Logger; конфиг/env проекта не исполняются.
- Реальный URL и токены не попадают в репозиторий или диагностический вывод.
- Windows x64, Linux, macOS; без самописных парсеров и shell-строк.
- При ошибке установки проект сохраняется; чужие файлы не перезаписываются.
- Выполнить typescript-craftsmanship, code-simplifier и финальное ревью.

## Review Focus

- Ошибочный конфиг/env в cwd не мешает create/help — task 1 integration.
- Токен не уходит на redirect и не виден в ошибках/установке — task 2/3 tests.
- Traversal, symlink, Windows-имена и HBS-коллизии — task 2 tests.
- Неинтерактивный запуск не зависает; неизвестные переменные отклоняются — task 3.
- Ошибка/отмена pnpm сохраняет проект; файлы не перезаписываются — task 3.

## Task 1: Встроенная команда

Files: application/{bootstrap,run,help}.ts, create/options.ts,
tests/integration/create.test.ts, packages/cli/tests/bootstrap.test.ts.
Interface: parseCreateOptions(args) → CreateOptions; createHelp();
runCreate(options, { root, logger, signal }) → Promise<void>.

- [x] Написать и выполнить RED integration: create --help обходит broken config/env,
      отсутствие repository даёт собственную ошибку, а не config error.
- [x] Добавить отдельный маршрут, парсер с позиционным каталогом и резерв имени.
- [x] Выполнить targeted integration и bootstrap tests, убедиться в GREEN.

## Task 2: Архивы и HBS

Files: create/{repository,archive,manifest,render,defaults}.ts,
packages/cli/tests/create-template.test.ts.
Interface: downloadTemplates(repository, ref, token, signal) → ArchiveFile[];
readTemplates(files) → Template[]; renderTemplate(template, variables) → ArchiveFile[].

- [x] Написать RED tests: HBS/json/binary, strict missing values, collision,
      traversal/symlinks, malformed manifest, auth/ref/redirect.
- [x] Реализовать ограниченное чтение архива без автоматической записи,
      Zod manifest, рендеринг и предварительную проверку файлов.
- [x] Выполнить `bun test packages/cli/tests/create-template.test.ts`, получить GREEN.

## Task 3: Координация, вопросы и установка

Files: create/{run,variables,install}.ts, tests/integration/create.test.ts,
docs/CREATE.md, README.md, docs/{STATUS,REFACTOR}.md, scripts/verify-package.ts.
Interface: runCreate использует результаты Task 2; installDependencies(directory,
signal) → Promise<void>. Встроенные name/scope и --set формируют строковый контекст.

- [x] Добавить RED integration: настоящий архив и pnpm install без зависимостей,
      skip-install, defaults/overrides, ошибки, сохранность каталога, secret isolation.
- [x] Реализовать вопросы Inquirer, эксклюзивную запись и Execa install.
- [x] Выполнить targeted unit/integration, затем отдельный code-simplifier.
- [x] Обновить документацию, smoke для установленного tarball, выполнить pnpm check.
- [x] Провести независимое итоговое ревью и финальный просмотр diff.
