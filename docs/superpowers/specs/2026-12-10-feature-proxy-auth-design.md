> Уточнение 2026-12-11: gateway повторяет выбор при новом запросе manifest,
> ресурсы привязаны к выбранному URL. Старое закрепление gateway на весь процесс
> заменено [новым контрактом](2026-12-11-feature-proxy-reselection-design.md).

# Авторизация через feature-прокси

Пользователь подтвердил: авторизация, Cookie и Set-Cookie должны проходить
через feature-прокси без дополнительных настроек.

## Контракт

- Authorization и Cookie передаются в same-origin feature/default upstream
  для manifest, ресурсов, API и подключения WebSocket. Host и транспортные
  hop-by-hop/forwarded заголовки не копируются; redirects сервер не следует.
- HTTP Set-Cookie передаются раздельными заголовками, включая ответы 401/403,
  redirects и удаления cookies. Domain/security/expiry/extension attributes
  сохраняются. Path=/ сохраняется; scoped Path upstream МФЕ сопоставляется
  внешнему mount прокси, включая стандартный CHEF_APP_PREFIX при strip ingress.
- Ответы manifest не разделяются между пользователями и не кешируются сервером.
  Реестр сохраняет только выбранный источник. Последующий запрос manifest
  заново выполняет авторизацию на закреплённом источнике. Неуспешная проба
  одного пользователя не выдаёт его ответ/cookies другому.
- Источник выбирается только после валидного manifest. Только исходный 404
  запускает fallback; после закрепления источник не меняется. Лимиты: 1024
  источника, 16 одновременных manifest-запросов, 2 MiB на manifest, 30 секунд.
- Auth redirects внутри upstream mount переводятся на прокси; внешние IdP
  остаются внешними, credentials сервером туда не отправляются.
- Login/API до первого успешного manifest выполняет собственную manifest-пробу.
  При 3xx/401/403 общий Source не закрепляется. Служебная HttpOnly-cookie
  __chef_feature_route сохраняет маршрут на 30 минут между запросами/репликами,
  чтобы login не повторял manifest-пробу и не инвалидировал challenge.
  Cookie не содержит credentials, удаляется после успешного manifest и не
  передаётся upstream. На HTTPS используется Secure/SameSite=None для POST
  callback от IdP, на HTTP — Lax. Сервер не доверяет URL из cookie: она выбирает
  только feature/default, адрес вычисляется из проверенного origin/mount.
  Подсказка не даёт прав доступа; каждый запрос авторизует upstream.
  API отправляется один раз, его статус не запускает fallback.
- Set-Cookie из WebSocket handshake общий транспорт не передаёт; HTTP login
  перед подключением WebSocket поддерживается.

Cookie, уже установленная браузеру под другим Path, не видна запросу прокси.
Прокси может перенести Path только в полученном Set-Cookie; для ранее выданной
scoped-cookie потребуется авторизация через новый путь либо общая session cookie.
HTTP-only cookies остаются HTTP-only; клиентский код их не читает.

## Проверки

Два пользователя, конкурентные 401/200, повторные manifest без replay cookies,
feature/default/legacy режимы, HTTP и WebSocket credentials, несколько cookies,
Expires с запятой, logout Max-Age=0, Path, root/host cookies и redirects.
Chromium проверяет A → B → C, scoped HttpOnly cookies, два изолированных
контекста и login/logout через gateway со снятыми ingress-префиксами.
