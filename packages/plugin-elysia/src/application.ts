import { Elysia, type AnyElysia } from "elysia";
import { ChefError } from "@micro-chef/core";
import { normalizeServerOptions, type CspHeader } from "@micro-chef/server";
import { installRequestLogging } from "./logging";
import { attachModuleLifecycle } from "./elysia-adapter";
import { installResponsePolicies } from "./response";
import type { ResponseHeaderPolicy } from "./response-headers";
import type { ServerModule, ServerContext, ServerHook } from "./types";
import { validateServerModule } from "./server-module";
import {
  getProxyRegistration,
  releaseProxyResources,
} from "./proxy-registration";

function checkRootReplacement(
  root: AnyElysia,
  owner: string,
  previousOwners: readonly string[],
  logger: ServerContext["logger"],
) {
  const message = `Серверный модуль ${owner} заменил корень Elysia в setup.`;
  const previous = previousOwners.join(", ");
  const registration = getProxyRegistration(root);
  if (registration) {
    const features = [];
    if (registration.resolver) {
      features.push("resolver адресов backend");
    }
    if (registration.requestProxy) {
      features.push("серверный прокси");
    }
    throw new ChefError(
      `${message} На прежнем экземпляре (модули ${previous || owner}) останутся обязательные обработчики (${features.join(", ")}). Используйте переданный экземпляр Elysia.`,
    );
  }
  if (previous) {
    logger.warn(
      `${message} Настройки модулей ${previous} могут быть потеряны.`,
    );
  }
}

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
    hook: ServerHook,
    initial: AnyElysia = new Elysia(),
  ): Promise<AnyElysia> {
    applications.add(initial);
    const configured = await hook(initial, hookContext);
    if (configured !== undefined && !(configured instanceof Elysia)) {
      throw new ChefError(
        `Серверный модуль: ${name} должен вернуть Elysia или undefined`,
      );
    }
    const app = configured ?? initial;
    applications.add(app);
    await app.modules;
    if (
      name === "routes" &&
      (getProxyRegistration(initial) || getProxyRegistration(app))
    ) {
      throw new ChefError(
        "Серверный модуль: routes изолирован от корня Elysia. Регистрируйте прокси и resolver адресов backend в setup",
      );
    }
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
    const rootOwners: string[] = [];
    for (const [index, { setup }] of modules.entries()) {
      if (!setup) {
        continue;
      }
      const owner = `№${index + 1}`;
      const configured = await runHook("setup", setup, app);
      if (configured !== app) {
        checkRootReplacement(app, owner, rootOwners, context.logger);
        rootOwners.length = 0;
        app = configured;
      }
      rootOwners.push(owner);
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
      attachModuleLifecycle(app, application);
      await app.modules;
    }

    // Generate and log the internal ID before applying explicit outgoing header deletions.
    installRequestLogging(app as Elysia, context.logger);

    installResponsePolicies(app, responseHeaders, csp);

    return app as Elysia;
  } catch (error) {
    for (const application of [...applications].reverse()) {
      try {
        if (application.server) {
          await application.stop(true);
        }
      } catch {
        context.logger.error(
          "Не удалось остановить сервер после ошибки инициализации",
        );
      }
      await releaseProxyResources(application, context.logger);
    }

    throw error;
  }
}
