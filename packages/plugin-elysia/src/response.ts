import type { AnyElysia } from "elysia";
import { ChefError } from "@micro-chef/core";

/** Pinned Elysia response boundary: also covers early returns, errors and literal routes. */
export function wrapResponse(
  app: AnyElysia,
  setting: string,
  transform: (request: Request, response: Response) => Response,
): void {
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

  // wrap is internal upstream; HTTP and HMR compatibility tests guard this pinned integration.
  app.wrap((handle) => async (request: Request) => {
    const response: unknown = await handle(request);
    // Successful WebSocket upgrades have no HTTP Response to decorate.
    return response instanceof Response
      ? transform(request, response)
      : response;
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
