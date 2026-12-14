import type { AnyElysia } from "elysia";
import { ChefError } from "@micro-chef/core";
import type { CspHeader } from "@micro-chef/server";
import { appendCsp } from "./csp";
import type { ResponseHeaderPolicy } from "./response-headers";
import { wrapRequest } from "./elysia-adapter";

/** A single wrapper keeps both policies active when Elysia deduplicates plugins. */
export function installResponsePolicies(
  app: AnyElysia,
  headers: ResponseHeaderPolicy | undefined,
  csp: CspHeader | undefined,
): void {
  if (!headers?.enabled && !csp) {
    return;
  }
  const setting = headers?.enabled
    ? "server.headers / backends.headers"
    : "security.csp";
  if (!app.config.aot) {
    throw new ChefError(
      `${setting} требует AOT-компиляции Elysia: уберите aot: false и ELYSIA_AOT=false`,
    );
  }
  if (app.config.serve?.routes !== undefined) {
    throw new ChefError(
      `${setting} не поддерживает serve.routes: зарегистрируйте маршруты через Elysia`,
    );
  }
  if (app.config.serve?.error !== undefined) {
    throw new ChefError(
      `${setting} не поддерживает serve.error: используйте Elysia.onError`,
    );
  }

  wrapRequest(app, (handle) => async (request) => {
    const response = await handle(request);
    // Successful WebSocket upgrades have no HTTP Response to decorate.
    if (!(response instanceof Response)) {
      return response;
    }

    const outgoing = headers ? headers.apply(request, response) : response;
    return csp
      ? updateResponseHeaders(outgoing, (values) => appendCsp(values, csp))
      : outgoing;
  });
}

export function updateResponseHeaders(
  response: Response,
  update: (headers: Headers) => void,
): Response {
  try {
    // Keep Bun body metadata (including inferred MIME types) whenever headers are mutable.
    update(response.headers);
    return response;
  } catch (error) {
    if (!(error instanceof TypeError)) {
      throw error;
    }
    // Redirects and fetched responses may have immutable headers. Never consume their body.
    const headers = new Headers(response.headers);
    update(headers);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}
