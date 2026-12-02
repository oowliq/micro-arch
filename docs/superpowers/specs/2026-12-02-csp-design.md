# CSP с явными разрешёнными источниками

Дата: 2026-12-02. Статус: утверждён пользователем, реализован.

## Цель и выбранный подход

Пользователь выбрал политику разрешённых доменов по типам ресурсов:
внешние картинки, скрипты и запросы разрешаются через chef.config.ts.
Это allowlist CSP, а не технический режим Strict CSP с nonce/hash.

Рассмотрены два подхода:

- Типизированные директивы и запрещающие defaults — выбран пользователем;
  позволяют явно контролировать домены и сохранять статическую раздачу HTML.
- Nonce/hash и strict-dynamic — дают другую модель доверия скриптам,
  требуют интеграции с HTML/runtime; не входят в эту задачу.

Публичный контракт и defaults ниже утверждены пользователем.

## Публичный контракт

```ts
export default defineConfig({
  app: { scope: "demo", name: "shell" },
  security: {
    csp: {
      reportOnly: false,
      directives: {
        imgSrc: ["'self'", "https://images.example.com"],
        scriptSrc: ["'self'", "https://scripts.example.com"],
        connectSrc: ["'self'", "https://api.example.com"],
      },
    },
  },
});
```

- Нет security.csp или csp: false — Chef не генерирует CSP, сохраняя
  совместимость существующих проектов. csp: true и csp: {} включают defaults.
- reportOnly по умолчанию false. true выбирает заголовок
  Content-Security-Policy-Report-Only; сборщик отчётов в задачу не входит.
- directives — типизированный объект с camelCase именами стандартных директив.
  Основные поля: defaultSrc, scriptSrc, scriptSrcElem, scriptSrcAttr,
  styleSrc, styleSrcElem, styleSrcAttr, imgSrc, fontSrc, connectSrc,
  mediaSrc, workerSrc, childSrc, frameSrc, objectSrc, baseUri,
  formAction, frameAncestors. Булевый upgradeInsecureRequests поддерживается
  отдельно как директива без значений; по умолчанию выключен для локального HTTP.
- Каждая заданная директива заменяет соответствующий список целиком.
  Пустой список означает 'none', а не отсутствие ограничения.
  'none' нельзя сочетать с другими источниками.
- Неизвестные поля, пустые источники, разделители директив и управляющие
  символы отклоняются с русской ошибкой и путём поля. Источники используют
  стандартную CSP-запись; автоматического добавления кавычек или доменов нет.
- Схемы data:/blob:, wildcard и unsafe-* не входят в production defaults;
  их разрешение требует явного указания пользователем.

## Defaults и композиция

Production defaults:

```text
default-src 'none'
script-src 'self'
script-src-attr 'none'
style-src 'self'
img-src 'self'
font-src 'self'
connect-src 'self'
object-src 'none'
worker-src 'none'
base-uri 'none'
form-action 'self'
frame-ancestors 'none'
```

Остальные fetch-директивы наследуют default-src, если для них нет более
специфичного fallback. Inline-скрипты, eval, внешние ресурсы, frames/workers
по умолчанию не разрешаются. Inline-стили также требуют явного разрешения.

Композиция: defaults → родительский preset → дочерний preset → проект →
существующие configTransformers. Объекты CSP объединяются по известным полям,
словарь directives — по именам директив; массивы источников заменяются.
csp: false отключает унаследованную политику; последующее true или объект
снова включает defaults без восстановления ранее отключённых разрешений.
Различия окружений задаются существующей фабрикой конфига по command/mode/target.

В dev стандартные исключения ограничены inline-стилями для CSS HMR и
конкретным WebSocket endpoint HMR. Они действуют только для директив,
которые пользователь явно не переопределил, и документируются отдельно.
Не добавлять unsafe-eval автоматически: использовать совместимый devtool,
если проверка закреплённого Rsbuild выявит eval в стандартном режиме.
Production и preview не получают dev-исключений.

## Интеграция и границы

- CSP относится к документу host. Remote не расширяет политику host;
  общий Chef-пресет позволяет разделять настройки между приложениями.
- Federation entries не становятся разрешёнными источниками автоматически.
  При прямых cross-origin загрузках нужны соответствующие scriptSrc,
  connectSrc и при необходимости styleSrc/fontSrc/imgSrc. Dev-прокси
  с same-origin ресурсами использует 'self'. CSP не заменяет CORS.
- Полная схема ChefConfig остаётся в CLI; контракт/сериализация CSP —
  в @micro-chef/server. Core не получает HTTP-зависимостей.
- Rsbuild адаптер передаёт итоговую политику через server.headers.
  Существующий build snapshot переносит заголовок в preview/standalone.
  Preview использует политику сборки, не пересобирает её из текущего конфига.
- При включённом управляемом CSP ручной CSP-заголовок в rsbuild.configure
  вызывает явную ошибку конфликта (имена заголовков без учёта регистра).
  Не допускать молчаливой потери или двойного применения политики.
- При отдельном nginx/CDN, обслуживающем dist без Chef-сервера, владелец
  размещения должен выставить эквивалентный HTTP-заголовок. Генерация ingress,
  nginx-конфигов, CSP meta tags и runtime-агрегация разрешений remotes вне задачи.

## Уточнения при реализации

- Chromium подтвердил, что без worker-src браузер использует script-src
  раньше default-src и разрешает same-origin Worker. Для обещанного запрета
  workers добавлен явный worker-src 'none'; отдельный тест воспроизвёл проблему.
- CSP проверяется также после поздних hooks: перед server build snapshot,
  после создания dev middleware и после provider.startDev. Ошибка освобождает
  ресурсы через существующий lifecycle. HMR-исключение пересчитывается после
  native-нормализации без разрешения перезаписать саму политику.
- HMR поддерживает порт <port>; разделители пути кодируются для CSP. Явный
  connectSrc отключает вычисление HMR URL. Сравнение none регистронезависимое.
- Rsbuild 2.3.6 уже использует cheap-module-source-map в dev. Дополнительная
  настройка source maps не нужна; unsafe-eval автоматически не добавляется.

## Проверка и завершение

Проверить defaults, сериализацию, валидацию, композицию пресетов,
отключение/повторное включение, reportOnly и конфликты ручных заголовков.
HTTP-проверки: dev, preview, перенесённый standalone и вложенные SPA-маршруты.
Chromium: разрешённые внешние картинка/скрипт загружаются, запрещённые
источники и inline-скрипт блокируются, reportOnly не блокирует; host/remote,
динамические чанки и локальный HMR работают при нужных разрешениях.

После реализации обязательны code-simplifier, финальный craftsmanship review,
проверка diff и pnpm check. Обновить STATUS, основной дизайн и документацию
конфигурации; сохранить существующие пользовательские изменения в STATUS.
Windows не считать проверенной без Windows CI. Коммит и push не запрошены.

Проверка поведения Worker: [MDN worker-src](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/worker-src).

## Расширение: единая CSP на всех ответах Elysia

Утверждено пользователем после реализации первоначальной CSP: политика должна
централизованно применяться к пользовательским маршрутам, JSON/HTML, ошибкам,
redirects, статике и backend-прокси в dev/preview/standalone.

- ServerDevelopmentInput и ServerBuildSettings получают опциональный csp:
  готовый CspHeader. Core и публичная настройка chef.config.ts не меняются.
- Elysia накладывает политику на финальный Response после всех пользовательских
  обработчиков. Тело остаётся потоком, статус/headers/cookies сохраняются.
- Отличающаяся CSP ответа сохраняется вместе с общей (несколько политик
  применяются совместно); совпадающая не дублируется. Enforce и report-only
  не удаляют друг друга. Отключённый CSP не меняет чужие заголовки.
- Wrapper устанавливается на фактически возвращённое configure приложение
  после загрузки модулей. Жизненный цикл и WebSocket upgrade сохраняются.
- Настройки build snapshot передаются явно, а не угадываются по произвольным
  заголовкам. Это сохраняет поведение manual headers и csp: false.

Техническое решение исполнителя: в Elysia 1.4.32 глобальные hooks/default
headers не покрывают все пути ответа (проверено HTTP-пробами). Для единой
финальной границы используется internal Elysia.wrap, изолированный в одном
модуле; обновление Elysia требует повторения compatibility tests.

Совместимость Elysia 1.4.32 проверена отдельно: managed CSP требует AOT;
`aot: false`/`ELYSIA_AOT=false`, `serve.routes` и `serve.error` отклоняются
до запуска, поскольку обходят общий Response wrapper. Ошибки Bun вне Elysia
не входят в эту границу. `wrap` отключает native static optimization Elysia,
включая автоматический ETag литеральных маршрутов; явные ETag/304 сохраняются.
Для сохранения MIME и файловых метаданных заголовок добавляется к исходному
Response; пересоздание с тем же телом нужно только при immutable headers.
