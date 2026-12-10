# План серверного feature-прокси

> Исполнение: superpowers:executing-plans, последовательно в текущем workspace.

**Цель:** отдельный серверный пакет с fallback только по 404 manifest.
**Архитектура:** политика нового пакета поверх общего Elysia HTTP/WS транспорта.
**Стек:** Bun, TypeScript, Elysia 1.4.32, Zod, tsdown, pnpm.
**Дизайн:** ../specs/2026-12-10-feature-proxy-design.md.

## Ограничения

Русские сообщения и документы; нейтральные адреса; Core без серверной политики.
Закреплённые версии сохраняются. Runtime env не встраиваются при build.

## Проверка рисков

Ошибки feature не скрываются; API не повторяются; исходный body сохраняется;
локальные пути не захватываются; loop/traversal не дают произвольный upstream.

## Задачи

- [x] Добавить RED HTTP-тесты нового пакета, затем schema/selector/proxy/module.
      Изменения: packages/server-feature-proxy, публичный proxy subpath Elysia,
      общий reader manifest в server. Проверка: bun test пакета.
- [x] Проверить реальный WebSocket и shutdown; schema/security/concurrency.
- [x] Добавить standalone/Chromium цепочку, tarball smoke и граф Turbo.
- [x] Выполнить code-simplifier, независимый финальный review, исправить findings.
- [x] Обновить руководство/STATUS/REFACTOR, выполнить pnpm check, проверить diff.

## Ход выполнения

Выбран текущий чистый feature workspace feat/mvp; новая изолированная копия
не нужна. Пользователь уже согласовал решение и прямо запросил реализацию.
Дополнительный approval планирования не требуется. Коммит/публикация не запрошены.

Первые 12 HTTP-тестов прошли RED на пустом обработчике, затем GREEN.
WebSocket-регрессия воспроизвела ошибку upgrade при копировании Request;
транспорт теперь получает отдельные headers, сохраняя исходный Request.
Code-simplifier убрал повторную валидацию options и чтение DOM, сохранил
общий transport и ограниченный reader manifests без копирования.
Независимый reviewer проверил итоговый код. Три замечания воспроизведены
RED → GREEN: потеря hop-маркера через Connection, закрепление неполного
manifest, отсутствие предела параллельных probes. Добавлены MF shape-check,
очистка headers перед внутренним маркером и лимит 16 probes.
Риск idle timeout не воспроизвёлся локально даже при 2500 мс против idleTimeout=1;
явное отключение idle timeout до probe согласовано с общим HTTP transport,
добавлена реальная проверка медленного upstream. Это защитное уточнение,
не подтверждённая локальная ошибка. Уточнены legacy routing и WS Set-Cookie.
Первый полный check: 34/34, 354 unit, 141 integration, 50 Chromium, 9 tarballs.
После review-исправлений финальный pnpm check: 34/34 задачи (24 из кеша),
358 unit, 141 integration, 50 Chromium, девять tarballs и сайт.
Форматирование документации и окончательный diff проверены; изменения не коммитились.

## Уточнение пользователя: без настроек

- [x] Удалить config/options и origin env; источники вычислять из URL запроса.
- [x] Feature сначала через штатный handler; network fallback только на 404.
- [x] Сохранить выбор для assets/API/WS, поддержать strip ingress и вложенные MFE.
- [x] Обновить HTTP/WS/Chromium и package smoke, провести simplification/review.
- [x] Финальный pnpm check, документы/STATUS и diff.

Новые тесты сначала воспроизвели обязательность options (18 отказов), затем
прошли без настроек. Root deployment и conditional requests воспроизведены
отдельными регрессиями. Старый раздел выше сохраняет историю первого варианта;
актуальный контракт — обновлённый design и FEATURE-PROXY.md.

Независимое review обновлённого контракта выявило три случая, подтверждённые
RED → GREEN: потеря native Bun params при копировании Request, зависший
локальный handler/stream после close и захват всего D корневым manifest.
Сохранён исходный Request и метод, cold HEAD делегируется штатному серверу;
отмена ограничивает ожидание handler и закрывает reader. Корневой manifest
определяется после снятия D. Code-simplifier заменил линейный поиск mounts
по всем origins поиском родительских путей в Map; конфигурационная схема удалена.

Финальный pnpm check для варианта без настроек: 34/34 (8 из кеша), 364 unit,
141 integration, 50 Chromium, девять tarballs и сайт. После уточнения текста
дополнительно запущен docs:check. Код не коммитился и не публиковался.
