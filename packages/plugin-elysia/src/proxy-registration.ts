import type { AnyElysia, Elysia } from "elysia";
import type { Logger } from "@micro-chef/core";
import type { BackendTargetResolver } from "./backend-target";

// Server modules and the provider may load separate copies of the proxy entry point.
const proxyRegistration = Symbol.for("@micro-chef/plugin-elysia/proxy");

interface ProxyRegistration {
  resolver?: BackendTargetResolver;
  requestProxy: boolean;
  resources: AsyncDisposableStack;
}

type ProxyRoot = (AnyElysia | Elysia) & {
  [proxyRegistration]?: ProxyRegistration;
};

export function getProxyRegistration(app: ProxyRoot) {
  return app[proxyRegistration];
}

/** Keep the primary failure if cleanup itself fails. */
export async function releaseProxyResources(app: ProxyRoot, logger: Logger) {
  try {
    await getProxyRegistration(app)?.resources.disposeAsync();
  } catch {
    logger.error("Не удалось освободить ресурсы прокси");
  }
}

export function registerProxy(
  app: AnyElysia,
  close?: () => void | Promise<void>,
): ProxyRegistration {
  let registration = getProxyRegistration(app);
  if (!registration) {
    registration = {
      requestProxy: false,
      resources: new AsyncDisposableStack(),
    };
    Object.defineProperty(app, proxyRegistration, { value: registration });
  }
  if (close) {
    registration.resources.defer(close);
  }
  return registration;
}
