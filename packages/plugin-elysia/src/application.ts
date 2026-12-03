import { Elysia, type AnyElysia } from "elysia";
import { ChefError } from "@micro-chef/core";
import {
  normalizeServerOptions,
  type CspHeader,
  type RuntimeConfigSettings,
} from "@micro-chef/server";
import { registerRuntimeConfig } from "./runtime-config";
import { applyCsp } from "./csp";
import type { ServerConfig, ServerContext } from "./types";

export async function createApplication(
  configuration: ServerConfig | undefined,
  context: ServerContext,
  csp?: CspHeader,
  runtimeConfig?: RuntimeConfigSettings,
  basePath = "",
): Promise<Elysia> {
  const initial = new Elysia();
  let app: AnyElysia = initial;

  try {
    const configured = await configuration?.configure(initial, {
      ...context,
      options: normalizeServerOptions(context.options),
    });

    if (configured !== undefined) {
      if (!(configured instanceof Elysia)) {
        throw new ChefError(
          "chef.server.config.ts: configure должен вернуть Elysia или undefined",
        );
      }

      app = configured;
    }

    await app.modules;

    if (initial.server || app.server) {
      throw new ChefError(
        "chef.server.config.ts: configure не должен запускать сервер: listen управляет Micro Chef",
      );
    }

    const base = basePath.replace(/\/+$/, "");
    if (base || app.config.prefix) {
      const application = app;
      app = new Elysia({ ...application.config, prefix: "" }).group(
        base,
        (group) => group.use(application),
      );
      for (const hook of application.event.start ?? []) {
        app.onStart(hook.fn);
      }
      for (const hook of application.event.stop ?? []) {
        app.onStop(hook.fn);
      }
      await app.modules;
    }

    if (runtimeConfig) {
      registerRuntimeConfig(app, runtimeConfig);
    }

    if (csp) {
      applyCsp(app, csp);
    }

    return app as Elysia;
  } catch (error) {
    if (app.server) {
      await app.stop(true);
    }

    if (initial !== app && initial.server) {
      await initial.stop(true);
    }

    throw error;
  }
}
