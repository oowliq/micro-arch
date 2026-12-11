# Feature backend через Kubernetes DNS

Пользователь подтвердил реализацию в @micro-chef/server-feature-proxy,
подключаемую через существующий пресет без дополнительных настроек.
Трансформер сохраняет обычный upstream при build; service feature имеет суффикс
из CHEF_DEPLOYMENT_PREFIX, например demo-api-feature-42 вместо demo-api.

## Контракт

Корневой ServerModule дополнительно регистрирует resolver для backends при
непустом deployment и target=kubernetes. target передаётся серверному контексту
из build metadata (и из dev контекста). Обычные routes, remote resource proxy и
MFE gateway не проходят backend resolver; прежние headers/credentials сохраняются.

Resolver определяет namespace и cluster domain по DNS search Pod (/etc/resolv.conf).
Поддерживаются service, service.<текущий namespace>, service.namespace.svc и
полный service.namespace.svc.<cluster domain>. Внешние FQDN, IP, localhost и
неоднозначные двухкомпонентные имена вне текущего namespace остаются как есть.
Для cross-namespace используйте форму .svc. При отсутствии DNS контекста Pod
short names не изменяются; полностью квалифицированные .svc имена распознаются.

Суффикс добавляется только к первому DNS label. Scheme/порт/путь/query сохраняются.
Повторного суффикса нет. Уже явно заданный feature host используется как есть.
Невалидный для DNS deployment — явная ошибка; слишком длинное имя feature Service
не запрашивается, используется обычный backend (такой Service не может существовать).

До отправки тела проверяются A/AAAA feature Service. Есть адрес — выбирается
feature. Только ENOTFOUND/ENODATA для обеих семей означает fallback; SERVFAIL,
timeout/refused/cancel не маскируются default. DNS timeout ограничен 2 секундами,
отключение клиента прекращает ожидание; остановка сервера отменяет DNS queries.
Одновременные пробы одного имени объединяются, завершённые результаты не кешируются
пакетом. DNS CoreDNS/OS может кешировать данные независимо от Chef.

HTTP запрос, upload и WS handshake отправляются одному выбранному upstream;
API 404/5xx/network errors не вызывают повтор запроса. DNS доказывает существование
ClusterIP Service, не readiness endpoints. HTTP cookies/Set-Cookie передаются
штатным backend transport; дополнительные правила переписывания не вводятся.

## Проверки

Unit: адреса, DNS absence vs failure, появление feature без restart, concurrency,
abort/close, activation и target. Integration: настоящий DNS UDP fixture,
потоковый POST ровно один раз, headers/cookies, API404 без fallback, WS source,
production preset module без options. Общий pnpm check, refinement и review.
