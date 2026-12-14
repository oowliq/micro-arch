import type { AnyElysia } from "elysia";
import { ChefError } from "@micro-chef/core";
import { getProxyRegistration, registerProxy } from "./proxy-registration";

export type BackendTargetResolver = (
  target: string,
  signal: AbortSignal,
) => string | Promise<string>;

/** Applies only to configured backends, after local routes have had priority. */
export function installBackendTargetResolver(
  app: AnyElysia,
  resolver: BackendTargetResolver,
  close?: () => void | Promise<void>,
): void {
  const registration = registerProxy(app, close);
  if (registration.resolver) {
    throw new ChefError("Resolver адресов backend уже зарегистрирован");
  }
  registration.resolver = resolver;
}

export function getBackendTargetResolver(
  app: AnyElysia,
): BackendTargetResolver | undefined {
  return getProxyRegistration(app)?.resolver;
}

/** A resolver may share a DNS query; abort this caller without cancelling other callers. */
export function awaitBackendTarget(
  pending: string | Promise<string>,
  signal: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(pending).then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
    if (signal.aborted) {
      abort();
    }
  });
}
