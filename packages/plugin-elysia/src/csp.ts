import type { AnyElysia } from "elysia";
import { ChefError } from "@micro-chef/core";
import type { CspHeader } from "@micro-chef/server";

/** Elysia 1.4.32's response boundary also covers native routes, early returns and errors. */
export function applyCsp(app: AnyElysia, { name, value }: CspHeader): void {
  if (!app.config.aot) {
    throw new ChefError(
      "security.csp требует AOT-компиляции Elysia: уберите aot: false и ELYSIA_AOT=false",
    );
  }

  if (app.config.serve?.routes !== undefined) {
    throw new ChefError(
      "security.csp не поддерживает serve.routes: зарегистрируйте маршруты через Elysia",
    );
  }

  if (app.config.serve?.error !== undefined) {
    throw new ChefError(
      "security.csp не поддерживает serve.error: используйте Elysia.onError",
    );
  }

  // wrap is internal upstream; HTTP and HMR compatibility tests guard this pinned integration.
  app.wrap((handle) => async (request: Request) => {
    const response: unknown = await handle(request);

    // Successful WebSocket upgrades have no HTTP Response to decorate.
    if (!(response instanceof Response)) {
      return response;
    }

    const existing = response.headers.get(name);

    if (existing?.split(",").some((policy) => policy.trim() === value)) {
      return response;
    }

    try {
      // Preserve Bun's body metadata, including inferred MIME types and file responses.
      // Multiple policies are enforced together; retain route/upstream restrictions.
      response.headers.append(name, value);
      return response;
    } catch (error) {
      if (!(error instanceof TypeError)) {
        throw error;
      }

      // Redirects and fetched responses may have immutable headers.
      const headers = new Headers(response.headers);
      headers.append(name, value);

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }
  });
}
