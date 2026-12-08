import { Elysia, type AnyElysia } from "elysia";
import { ChefError } from "@micro-chef/core";
import { normalizeServerOptions, type CspHeader } from "@micro-chef/server";
import { installRequestLogging } from "./logging";
import { applyCsp } from "./csp";
import { wrapResponse } from "./response";
import type { ResponseHeaderPolicy } from "./response-headers";
import type { ServerModule, ServerContext, ServerHook } from "./types";
import { validateServerModule } from "./server-module";

export async function createApplication(
  configuration: ServerModule | ServerModule[] = {},
  context: ServerContext,
  csp?: CspHeader,
  basePath = "",
  responseHeaders?: ResponseHeaderPolicy,
): Promise<Elysia> {
  const modules = Array.isArray(configuration)
    ? configuration
    : [configuration];
  for (const module of modules) {
    validateServerModule(module);
  }

  const applications = new Set<AnyElysia>();
  const hookContext = {
    ...context,
    options: normalizeServerOptions(context.options),
  };

  async function runHook(
    name: "setup" | "routes",
    hook?: ServerHook,
    initial: AnyElysia = new Elysia(),
  ): Promise<AnyElysia> {
    applications.add(initial);
    const configured = await hook?.(initial, hookContext);
    if (configured !== undefined && !(configured instanceof Elysia)) {
      throw new ChefError(
        `Серверный модуль: ${name} должен вернуть Elysia или undefined`,
      );
    }
    const app = configured ?? initial;
    applications.add(app);
    await app.modules;
    if ([...applications].some((application) => application.server)) {
      throw new ChefError(
        `Серверный модуль: ${name} не должен запускать сервер: listen управляет Micro Chef`,
      );
    }
    return app;
  }

  try {
    responseHeaders?.validateCsp(csp);
    let app: AnyElysia = new Elysia();
    applications.add(app);
    for (const module of modules) {
      app = await runHook("setup", module.setup, app);
      if (app.config.prefix) {
        throw new ChefError(
          "Серверный модуль: setup не должен задавать prefix корневого сервера; используйте basePath или group",
        );
      }
    }

    const base = basePath.replace(/\/+$/, "");
    for (const module of modules) {
      if (!module.routes) {
        continue;
      }
      const application = await runHook("routes", module.routes);
      app.group(base, (group) => group.use(application));
      for (const hook of application.event.start ?? []) {
        app.onStart(hook.fn);
      }
      for (const hook of application.event.stop ?? []) {
        app.onStop(hook.fn);
      }
      await app.modules;
    }

    // Generate and log the internal ID before applying explicit outgoing header deletions.
    installRequestLogging(app as Elysia, context.logger);

    if (responseHeaders?.enabled) {
      wrapResponse(
        app,
        "server.headers / backends.headers",
        responseHeaders.apply,
      );
    }

    if (csp) {
      applyCsp(app, csp);
    }

    return app as Elysia;
  } catch (error) {
    for (const application of [...applications].reverse()) {
      if (application.server) {
        await application.stop(true);
      }
    }

    throw error;
  }
}
