import { Elysia, type AnyElysia } from "elysia";
import { ChefError } from "@micro-chef/core";
import { normalizeServerOptions, type CspHeader } from "@micro-chef/server";
import { applyCsp } from "./csp";
import type { ServerConfig, ServerContext } from "./types";

export async function createApplication(
  configuration: ServerConfig | undefined,
  context: ServerContext,
  csp?: CspHeader,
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
