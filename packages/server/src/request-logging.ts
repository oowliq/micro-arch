import type { Logger, LogFields } from "@micro-chef/core";
import type { ServerLogLevel } from "./types";

interface RequestLog {
  started: number;
  fields: LogFields;
  error?: Error;
}

const requests = new WeakMap<Request, RequestLog>();

function getRequestLog(request: Request): RequestLog {
  let entry = requests.get(request);
  if (!entry) {
    const suppliedId = request.headers.get("x-request-id");
    const requestId =
      suppliedId && /^[a-zA-Z0-9._-]{1,128}$/.test(suppliedId)
        ? suppliedId
        : crypto.randomUUID();
    entry = {
      started: performance.now(),
      fields: {
        "http.request.id": requestId,
        "http.request.method": request.method,
        "url.path": new URL(request.url).pathname,
      },
    };
    requests.set(request, entry);
  }
  return entry;
}

export function requestLogFields(request: Request): LogFields {
  return getRequestLog(request).fields;
}

export function recordRequestError(request: Request, error: unknown): void {
  if (error instanceof Error) {
    getRequestLog(request).error = error;
  }
}

/** Duration ends when the response is ready, without reading or buffering its body. */
export function logResponse(
  logger: Logger,
  request: Request,
  status: number,
): void {
  const { fields, started, error } = getRequestLog(request);
  const duration = Math.max(0, performance.now() - started);
  const message =
    process.env.NODE_ENV === "production"
      ? "HTTP-запрос обработан"
      : `${request.method} ${fields["url.path"]} → ${status} · ${duration.toFixed(1)} мс · ${fields["http.request.id"]}`;
  const details: LogFields = {
    ...fields,
    "event.dataset": "micro-chef.http",
    "event.action": "http_request",
    "event.duration": Math.round(duration * 1_000_000),
    "http.response.status_code": status,
    error,
  };
  if (status >= 500) {
    logger.error(message, details);
  } else if (status >= 400) {
    logger.warn(message, details);
  } else {
    logger.info(message, details);
  }
}

/** Apply the server's saved verbosity to custom loggers as well as the standard reporter. */
export function filterServerLogger(
  logger: Logger,
  level: ServerLogLevel = "info",
): Logger {
  const priorities = { silent: 0, error: 1, warn: 2, info: 3, verbose: 4 };
  const threshold = priorities[level];
  return {
    info(message, fields) {
      if (threshold >= 3) {
        logger.info(message, fields);
      }
    },
    warn(message, fields) {
      if (threshold >= 2) {
        logger.warn(message, fields);
      }
    },
    error(message, fields) {
      if (threshold >= 1) {
        logger.error(message, fields);
      }
    },
    debug(message, fields) {
      if (threshold >= 4) {
        logger.debug?.(message, fields);
      }
    },
    success(message, fields) {
      if (threshold >= 3) {
        (logger.success ?? logger.info).call(logger, message, fields);
      }
    },
    child(scope) {
      return filterServerLogger(logger.child?.(scope) ?? logger, level);
    },
  };
}
