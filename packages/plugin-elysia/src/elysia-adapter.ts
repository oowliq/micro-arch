import type {
  AnyElysia,
  Elysia,
  ErrorHandler,
  PreHandler,
  AfterResponseHandler,
} from "elysia";

// Elysia 1.4.32 does not expose a public hook covering early replies, literal
// routes and upgrades together. An upgrade need not return an HTTP Response.
export function wrapRequest(
  app: AnyElysia,
  wrap: (
    handle: (request: Request) => unknown,
  ) => (request: Request) => Promise<unknown>,
): void {
  // Pass through each function: Elysia deduplicates wrappers by source text in use().
  app.wrap(wrap);
}

// Elysia snapshots hooks at registration. Observe existing routes and future
// Chef fallbacks without changing the scope of any application middleware.
export function observeErrors(app: Elysia, observe: ErrorHandler): void {
  app.onError(observe);
  const errorHook = app.event.error?.pop();
  if (errorHook) {
    app.event.error?.unshift(errorHook);
    for (const route of app.routes) {
      route.hooks.error = [errorHook, ...(route.hooks.error ?? [])];
    }
  }
}

export function observeDynamicRequests(
  app: Elysia,
  begin: PreHandler,
  finish: AfterResponseHandler,
): void {
  app.onRequest(begin);
  const requestHook = app.event.request?.pop();
  if (requestHook) {
    app.event.request?.unshift(requestHook);
  }
  // The dynamic handler's finally runs afterResponse even for early onRequest replies.
  app.onAfterResponse(finish);
  for (const route of app.routes) {
    route.hooks.afterResponse = [
      ...(route.hooks.afterResponse ?? []),
      { fn: finish },
    ];
  }
}

export function attachModuleLifecycle(app: AnyElysia, module: AnyElysia): void {
  for (const hook of module.event.start ?? []) {
    app.onStart(hook.fn);
  }
  for (const hook of module.event.stop ?? []) {
    app.onStop(hook.fn);
  }
}
