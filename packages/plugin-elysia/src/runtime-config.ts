import type { AnyElysia } from "elysia";
import { ChefError } from "@micro-chef/core";
import {
  readRuntimeConfig,
  type RuntimeConfigSettings,
} from "@micro-chef/server";

export function registerRuntimeConfig(
  app: AnyElysia,
  settings: RuntimeConfigSettings,
): void {
  if (app.config.prefix) {
    throw new ChefError(
      "runtimeConfig не поддерживает prefix экземпляра Elysia: используйте app.group для API и basePath для приложения",
    );
  }

  const conflict = app.routes.some((route) => {
    const path = app.config.strictPath
      ? route.path
      : route.path.replace(/\/$/, "");
    return path === settings.path;
  });

  if (conflict) {
    throw new ChefError(
      "Маршрут chef-runtime.json зарезервирован для runtime-конфигурации",
    );
  }

  const body = JSON.stringify(readRuntimeConfig(settings.variables));

  app.all(
    settings.path,
    ({ request }) => {
      const headers = new Headers({
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        Vary: "Origin",
      });
      const origin = request.headers.get("origin");
      const origins = settings.origins ?? [];

      if (origin && (origins.includes(origin) || origins.includes("*"))) {
        headers.set(
          "Access-Control-Allow-Origin",
          origins.includes("*") ? "*" : origin,
        );
      }

      if (request.method === "OPTIONS") {
        headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
        return new Response(null, { status: 204, headers });
      }

      if (request.method !== "GET" && request.method !== "HEAD") {
        headers.set("Allow", "GET, HEAD, OPTIONS");
        return new Response(null, { status: 405, headers });
      }

      return new Response(request.method === "HEAD" ? null : body, { headers });
    },
    { parse: "none" },
  );
}
