import {
  requestLogFields,
  logResponse,
  type CspHeader,
} from "@micro-chef/server";
import type { Logger } from "@micro-chef/core";
import type { ResponseHeaderPolicy } from "./response-headers";
import { appendCsp } from "./csp";

export function createHealthChecks(
  csp?: CspHeader,
  logger?: Logger,
  responseHeaders?: ResponseHeaderPolicy,
) {
  let started = false;
  let stopping = false;
  const checks = {
    "/health": () => started && !stopping,
    "/health/liveness": () => true,
    "/health/startup": () => started,
    "/health/readiness": () => started && !stopping,
  };
  const routes: Record<
    string,
    Record<Bun.Serve.HTTPMethod, (request: Request) => Response>
  > = {};

  for (const [path, check] of Object.entries(checks)) {
    const respond = (request: Request) => {
      const allowed = request.method === "GET" || request.method === "HEAD";
      const headers = new Headers({
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      if (!allowed) {
        headers.set("Allow", "GET, HEAD");
        return new Response(null, { status: 405, headers });
      }
      const available = check();

      return new Response(
        // Bun strips HEAD bodies while preserving the corresponding GET length.
        JSON.stringify({ status: available ? "ok" : "unavailable" }),
        { status: available ? 200 : 503, headers },
      );
    };

    const handle = (request: Request) => {
      const fields = requestLogFields(request);
      let response = respond(request);
      response.headers.set("x-request-id", String(fields["http.request.id"]));
      if (responseHeaders) {
        response = responseHeaders.apply(request, response);
      }
      if (csp) {
        appendCsp(response.headers, csp);
      }
      if (logger) {
        logResponse(logger, request, response.status);
      }
      return response;
    };

    // Explicit methods override Elysia's native method table as well as serve.routes.
    const methods = {
      GET: handle,
      HEAD: handle,
      POST: handle,
      PUT: handle,
      PATCH: handle,
      DELETE: handle,
      OPTIONS: handle,
    };
    routes[path] = methods;
    // Elysia normalizes trailing slashes after merging its native routes.
    routes[`${path}/`] = methods;
  }

  return {
    routes,
    markStarted() {
      started = true;
    },
    markStopping() {
      stopping = true;
    },
  };
}
