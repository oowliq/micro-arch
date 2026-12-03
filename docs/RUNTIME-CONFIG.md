# Публичная конфигурация при запуске

Один build и один Docker-образ могут работать с разными публичными настройками.
Chef читает выбранные env при запуске сервера, браузер получает их отдельным
JSON-запросом. Собственный HTML remote и meta-тег хоста для этого не нужны.

## Объявление

```ts
import { defineConfig } from "@micro-chef/cli";

export default defineConfig({
  app: { scope: "demo", name: "profile" },
  basePath: "/demo-profile",
  runtimeConfig: {
    apiUrl: "APP_API_URL",
    supportUrl: "APP_SUPPORT_URL",
  },
});
```

Слева публичные поля, справа **имена** переменных окружения, не их значения.
Все значения остаются строками. Все перечисленные env обязательны при запуске;
отсутствие любого из них останавливает запуск с именем поля/env без значений.
Пустая строка допустима. Имена полей и env состоят из латинских букв, цифр и `_`,
начинаются с буквы или `_`; поля `__proto__`, `constructor`, `prototype` запрещены.

Без `runtimeConfig` endpoint не регистрируется; `{}` публикует пустой объект.
При наследовании пресетов карта заменяется целиком; `{}` очищает унаследованную
карту. Трансформеры видят и могут заменить карту до валидации.

`PUBLIC_*` продолжают встраиваться при build. Для runtime используйте отдельные
имена, например `APP_API_URL`. В сборку сохраняется только карта имён;
весь `process.env` автоматически не публикуется. Любое объявленное поле доступно
посетителям приложения: пароли, приватные токены и ключи в карту не добавляют.

## Загрузка в приложении и remotes

Приложение объявляет `@micro-chef/runtime` своей зависимостью:

```ts
import { loadRuntimeConfig } from "@micro-chef/runtime";

export async function mount(container: HTMLElement) {
  const config = await loadRuntimeConfig();
  const response = await fetch(`${config.apiUrl}/profile`);
  container.textContent = JSON.stringify(await response.json());
}
```

Возвращается `Promise<RuntimeConfig>`, где `RuntimeConfig` — неизменяемый словарь
строк. Зависимый от настроек код запускается после `await`. Параллельные вызовы
для одного URL используют один запрос, успешный результат кешируется в памяти
копии runtime до перезагрузки страницы. После ошибки следующий вызов пробует снова.
HTTP-ошибки, некорректный JSON и значения не строкового типа отклоняются.

Стандартный Chef вычисляет адрес через `appUrl("/chef-runtime.json")` от publicPath
собственной JS-сборки. При `assetPrefix: "auto"` сохраняются origin remote,
basePath и префикс прокси/стенда. `@micro-chef/runtime` в `federation.shared`
отклоняется, включая нативный override: каждой сборке нужен свой publicPath.
Это не меняет общий контекст `deploymentPath` между отдельными копиями пакета.

При CDN или другом неавтоматическом assetPrefix задайте `server.publicUrl`
с адресом сервера приложения. Без него автоматический resolver выдаёт ошибку
до запроса. Для отдельного JSON или вне Rspack можно передать явный URL:

```ts
const config = await loadRuntimeConfig(
  "https://apps.example.com/demo-profile/chef-runtime.json",
);
```

Относительный явно переданный URL разрешается относительно страницы. Для
remote на другом origin указывайте абсолютный адрес. Допустимы только HTTP(S),
без учётных данных и fragment. При прямом запросе на другой origin настройте
`rsbuild.configure` → `server.cors.origin` (строка или массив строк) на сервере
конфига и CSP `connectSrc` хоста. Dev и `build --proxy-remotes` используют
существующий прокси ресурсов. JSON не зависит от HTML; разрешение root-relative
**federation entries** по-прежнему использует прежний deployment meta-контракт.

## Сервер

Dev, preview и standalone регистрируют `<basePath>/chef-runtime.json`.
В production путь берётся из настроек сборки. Внешний роутер снимает deployment
и application prefixes так же, как для остальных ресурсов. Endpoint поддерживает GET, HEAD,
OPTIONS; остальные методы получают 405. Ответы содержат `Cache-Control: no-store`,
подчиняются общей CSP и разрешённым CORS origins. Одноимённый пользовательский
маршрут — ошибка запуска. Имя `chef-runtime.json` зарезервировано при включённой
функции; не используйте его для файлов public. При стандартном loose routing
учитывается и конфликт пути с завершающим слешем. `prefix` экземпляра Elysia
влияет только на пользовательские маршруты внутри basePath и не переносит
служебный endpoint. [Единая адресация и proxy remotes](DEPLOYMENT.md).

Снимок env создаётся один раз при старте сервера. Для новых значений нужны
перезапуск сервера и повторная загрузка страницы, пересборка не требуется.
Standalone не исполняет заново chef.config.ts или chef.env.ts: env передаёт
окружение запуска. Dev/preview используют обычную подготовку env CLI.
Автоматическое наблюдение за файлами ConfigMap и обновление открытых вкладок
в эту функцию не входят. При раздаче только статики JSON должен предоставлять
сам хостинг; browser helper умеет загружать такой же словарь строк.

## Kubernetes ConfigMap

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: profile-runtime
data:
  APP_API_URL: /demo-profile/api
  APP_SUPPORT_URL: https://support.example.com
```

В контейнере Deployment подключите его как env:

```yaml
envFrom:
  - configMapRef:
      name: profile-runtime
```

После изменения ConfigMap выполните rollout Deployment. Env существующего
контейнера Kubernetes автоматически не заменяет. Образ и JS остаются прежними.
Доступ к Kubernetes API из приложения не нужен.

См. [документацию Kubernetes](https://kubernetes.io/docs/concepts/configuration/configmap/).
