import type { Elysia, PreHandler, AfterResponseHandler } from "elysia";
import {
  observeErrors,
  observeDynamicRequests,
  wrapRequest,
} from "./elysia-adapter";
import { updateResponseHeaders } from "./response";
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

function assignRequestId(request: Request): string {
  const id = String(requestLogFields(request)["http.request.id"]);
  request.headers.set("x-request-id", id);
  return id;
}

export function installRequestLogging(app: Elysia, logger: Logger): void {
  observeErrors(app, ({ request, error, code }) => {
    // Framework validation messages embed the entire input (body, headers or query).
    if (messages[code]) {
      const safe = new Error(messages[code]);
      safe.name = code === "VALIDATION" ? "ValidationError" : String(code);
      safe.stack = undefined;
      recordRequestError(request, safe);
    } else {
      recordRequestError(request, error);
    }
  });

  if (!app.config.aot) {
    const begin: PreHandler = ({ request, set }) => {
      set.headers["x-request-id"] = assignRequestId(request);
    };
    const finish: AfterResponseHandler = ({ request, response, set }) => {
      const status =
        response instanceof Response
          ? response.status
          : Number(set.status ?? 200);
      logResponse(logger, request, status);
    };
    observeDynamicRequests(app, begin, finish);
    return;
  }

  wrapRequest(app, (handle) => async (request) => {
    const requestId = assignRequestId(request);
    try {
      const response = await handle(request);
      if (!(response instanceof Response)) {
        logResponse(logger, request, 101);
        return response;
      }
      const outgoing = updateResponseHeaders(response, (headers) =>
        headers.set("x-request-id", requestId),
      );
      logResponse(logger, request, outgoing.status);
      return outgoing;
    } catch (error) {
      recordRequestError(request, error);
      logResponse(logger, request, 500);
      throw error;
    }
  });
}
