# Улучшение production HTTP

> Исполнение: superpowers:executing-plans, в текущей сессии.

**Цель:** реализовать согласованный [HTTP-контракт](../specs/2026-12-03-production-http-design.md).

**Архитектура:** Rsbuild сообщает immutable assets через нейтральный серверный
контракт. Elysia владеет подготовкой представлений и HTTP-раздачей; общий
backend transport обслуживает API и remote servers.

- [x] Добавить регрессии HTTP-кеширования, MIME, сжатия, HEAD/Range и proxy streaming;
      подтвердить отсутствие поведения до реализации.
- [x] Передать immutable assets из результата компиляции, подготовить ETag и
      сжатые файлы в server/, интегрировать условные запросы и выбор представления.
- [x] Сохранить no-store и подготовку runtime JS/HTML, CORS/CSP, realpath;
      проверить совместимость с deployment-префиксами.
- [x] Добавить X-Accel-Buffering: no, ограничить таймаут ожиданием заголовков,
      проверить долгий SSE и отмену клиента, сохранить сырые compressed bytes.
- [x] Проверить build/preview/standalone, выполнить code-simplifier и финальный
      craftsmanship review; запустить pnpm check, обновить SERVER/STATUS и diff review.

## Особое внимание

Ложные хеши в public; stale compressed runtime config; Accept-Encoding q=0;
валидаторы разных представлений; тело HEAD/304; выход symlink за root;
поток API дольше прежнего 30-секундного таймаута; Windows-пути.
