import { Elysia, type AnyElysia } from "elysia";
import { ChefError } from "@micro-chef/core";
import type { ServerOptions, ServerContext } from "./types";

export async function createApplication(
  options: ServerOptions,
  context: ServerContext,
): Promise<Elysia> {
  const initial = new Elysia();
  let app: AnyElysia = initial;

  try {
    const configured = await options.configure?.(initial, context);

    if (configured !== undefined) {
      if (!(configured instanceof Elysia)) {
        throw new ChefError(
          "server.configure должен вернуть Elysia или undefined",
        );
      }

      app = configured;
    }

    await app.modules;

    if (initial.server || app.server) {
      throw new ChefError(
        "server.configure не должен запускать сервер: listen управляет Micro Chef",
      );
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
