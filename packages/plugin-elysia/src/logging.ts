import type {
  Elysia,
  ErrorHandler,
  PreHandler,
  AfterResponseHandler,
} from "elysia";
import type { Logger } from "@micro-chef/core";
import {
  requestLogFields,
  recordRequestError,
  logResponse,
} from "@micro-chef/server";

const messages: Record<string, string> = {
  VALIDATION: "Запрос не прошёл проверку схемы",
  PARSE: "Не удалось разобрать тело запроса",
  INVALID_COOKIE_SIGNATURE: "Некорректная подпись cookie",
};

export function installRequestLogging(app: Elysia, logger: Logger): void {
  const observeError: ErrorHandler = ({ request, error, code }) => {
    // Framework validation messages embed the entire input (body, headers or query).
    if (messages[code]) {
      const safe = new Error(messages[code]);
      safe.name = code === "VALIDATION" ? "ValidationError" : String(code);
      safe.stack = undefined;
      recordRequestError(request, safe);
    } else {
      recordRequestError(request, error);
    }
  };
  // Elysia snapshots hooks when routes are registered. Attach observers to both existing
  // routes and future Chef fallbacks without regrouping user middleware or changing its scope.
  app.onError(observeError);
  const errorHook = app.event.error?.pop();
  if (errorHook) {
    app.event.error?.unshift(errorHook);
    for (const route of app.routes) {
      route.hooks.error = [errorHook, ...(route.hooks.error ?? [])];
    }
  }
  if (!app.config.aot) {
    const begin: PreHandler = ({ request, set }) => {
      const fields = requestLogFields(request);
      request.headers.set("x-request-id", String(fields["http.request.id"]));
      set.headers["x-request-id"] = String(fields["http.request.id"]);
    };
    const finish: AfterResponseHandler = ({ request, response, set }) => {
      const status =
        response instanceof Response
          ? response.status
          : Number(set.status ?? 200);
      logResponse(logger, request, status);
    };
    // The dynamic handler's finally runs afterResponse even for early onRequest replies.
    app.onRequest(begin);
    const requestHook = app.event.request?.pop();
    if (requestHook) {
      app.event.request?.unshift(requestHook);
    }
    app.onAfterResponse(finish);
    for (const route of app.routes) {
      route.hooks.afterResponse = [
        ...(route.hooks.afterResponse ?? []),
        { fn: finish },
      ];
    }
    return;
  }
  // The same pinned response boundary as CSP: lifecycle hooks omit early onRequest replies.
  app.wrap((handle) => async (request: Request) => {
    const fields = requestLogFields(request);
    request.headers.set("x-request-id", String(fields["http.request.id"]));
    try {
      let response: unknown = await handle(request);
      if (response instanceof Response) {
        try {
          response.headers.set(
            "x-request-id",
            String(fields["http.request.id"]),
          );
        } catch {
          const headers = new Headers(response.headers);
          headers.set("x-request-id", String(fields["http.request.id"]));
          response = new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers,
          });
        }
      }
      logResponse(
        logger,
        request,
        response instanceof Response ? response.status : 101,
      );
      return response;
    } catch (error) {
      recordRequestError(request, error);
      logResponse(logger, request, 500);
      throw error;
    }
  });
}
