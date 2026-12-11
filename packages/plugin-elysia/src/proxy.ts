import { ChefError } from "@micro-chef/core";
import type { AnyElysia } from "elysia";
import type { BackendProxyServer } from "./backend-websocket";

export { createBackendTransport } from "./backends";
export { createBackendWebSocketProxy } from "./backend-websocket";
export type { BackendProxyServer } from "./backend-websocket";
export { installBackendTargetResolver } from "./backend-target";
export type { BackendTargetResolver } from "./backend-target";

export type ServerRequestHandler = (
  request: Request,
) => Promise<Response | undefined>;

export type ServerRequestProxy = (
  request: Request,
  next: ServerRequestHandler,
  server?: BackendProxyServer | null,
) => Promise<Response | null | undefined>;

/** The module delegates local requests through next; null denotes a WebSocket upgrade. */
export function installRequestProxy(
  app: AnyElysia,
  proxy: ServerRequestProxy,
): void {
  if (!app.config.aot) {
    throw new ChefError("Серверный прокси требует AOT-компиляции Elysia");
  }
  // Keep the pinned Elysia wrap adaptation beside the existing response boundary.
  app.wrap((handle) => async (request: Request) => {
    const next: ServerRequestHandler = async (input) => {
      const response: unknown = await handle(input);
      return response instanceof Response ? response : undefined;
    };
    return (await proxy(request, next, app.server)) ?? undefined;
  });
}
