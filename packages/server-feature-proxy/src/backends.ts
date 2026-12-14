import { Resolver } from "node:dns/promises";
import { ChefError } from "@micro-chef/core";
import {
  featureServiceTarget,
  isDnsLabel,
  type KubernetesDns,
} from "./kubernetes";

const dnsQueryTimeoutMs = 2_000;

interface ServiceDnsResolver {
  resolve4(hostname: string): Promise<string[]>;
  resolve6(hostname: string): Promise<string[]>;
  cancel(): void;
}

async function hasAddresses(query: Promise<string[]>): Promise<boolean> {
  try {
    return (await query).length > 0;
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error.code === "ENOTFOUND" || error.code === "ENODATA")
    ) {
      return false;
    }
    throw error;
  }
}

async function serviceExists(
  resolver: ServiceDnsResolver,
  hostname: string,
): Promise<boolean> {
  const answers = await Promise.allSettled([
    hasAddresses(resolver.resolve4(hostname)),
    hasAddresses(resolver.resolve6(hostname)),
  ]);
  if (answers.some((answer) => answer.status === "fulfilled" && answer.value)) {
    return true;
  }
  for (const answer of answers) {
    if (answer.status === "rejected") {
      throw answer.reason;
    }
  }
  return false;
}

export function createFeatureBackends(
  deployment: string,
  dns?: KubernetesDns,
  resolver: ServiceDnsResolver = new Resolver({
    timeout: dnsQueryTimeoutMs,
    tries: 1,
  }),
) {
  const suffix = deployment.replace(/^\//, "");
  if (!isDnsLabel(suffix)) {
    throw new ChefError(
      "CHEF_DEPLOYMENT_PREFIX должен быть одним DNS label для feature backend",
    );
  }
  const pending = new Map<string, Promise<boolean>>();
  let closed = false;

  return {
    async resolve(target: string): Promise<string> {
      if (closed) {
        throw new ChefError("Feature backend resolver остановлен");
      }
      const feature = featureServiceTarget(target, suffix, dns);
      if (!feature) {
        return target;
      }
      let probe = pending.get(feature.hostname);
      if (!probe) {
        probe = serviceExists(resolver, feature.hostname).finally(() =>
          pending.delete(feature.hostname),
        );
        pending.set(feature.hostname, probe);
      }
      const exists = await probe;
      if (closed) {
        throw new ChefError("Feature backend resolver остановлен");
      }
      return exists ? feature.url : target;
    },
    close() {
      closed = true;
      resolver.cancel();
      pending.clear();
    },
  };
}
