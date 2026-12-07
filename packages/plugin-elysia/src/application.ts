import { Elysia, type AnyElysia } from "elysia";
import { ChefError } from "@micro-chef/core";
import { normalizeServerOptions, type CspHeader } from "@micro-chef/server";
import { installRequestLogging } from "./logging";
import { applyCsp } from "./csp";
import { wrapResponse } from "./response";
import type { ResponseHeaderPolicy } from "./response-headers";
import type { ServerModule, ServerContext, ServerHook } from "./types";

export async function createApplication(
  configuration: ServerModule | undefined,
  context: ServerContext,
  csp?: CspHeader,
  basePath = "",
  responseHeaders?: ResponseHeaderPolicy,
): Promise<Elysia> {
  const applications = new Set<AnyElysia>();
  const hookContext = {
    ...context,
    options: normalizeServerOptions(context.options),
  };

  async function runHook(
    name: "setup" | "routes",
    hook?: ServerHook,
  ): Promise<AnyElysia> {
    const initial = new Elysia();
    applications.add(initial);
    const configured = await hook?.(initial, hookContext);
    if (configured !== undefined && !(configured instanceof Elysia)) {
      throw new ChefError(
        `chef.server.ts: ${name} должен вернуть Elysia или undefined`,
      );
    }
    const app = configured ?? initial;
    applications.add(app);
    await app.modules;
    if ([...applications].some((application) => application.server)) {
      throw new ChefError(
        `chef.server.ts: ${name} не должен запускать сервер: listen управляет Micro Chef`,
      );
    }
    return app;
  }

  try {
    responseHeaders?.validateCsp(csp);
    const app = await runHook("setup", configuration?.setup);
    if (app.config.prefix) {
      throw new ChefError(
        "chef.server.ts: setup не должен задавать prefix корневого сервера; используйте basePath или group",
      );
    }

    const base = basePath.replace(/\/+$/, "");
    if (configuration?.routes) {
      const application = await runHook("routes", configuration.routes);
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
    for (const application of applications) {
      if (application.server) {
        await application.stop(true);
      }
    }

    throw error;
  }
}
