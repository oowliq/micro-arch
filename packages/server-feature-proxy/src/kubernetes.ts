import { readFile } from "node:fs/promises";
import { isIP } from "node:net";

export interface KubernetesDns {
  readonly namespace: string;
  readonly domain: string;
}

const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function isDnsLabel(value: string): boolean {
  return dnsLabel.test(value);
}

export function parseKubernetesDns(
  configuration: string,
): KubernetesDns | undefined {
  for (const line of configuration.split("\n")) {
    const [directive, ...domains] =
      line.split("#", 1)[0]?.trim().split(/\s+/) ?? [];
    if (directive !== "search") {
      continue;
    }
    for (const domain of domains) {
      const [namespace, service, ...cluster] = domain
        .replace(/\.$/, "")
        .split(".");
      if (
        namespace &&
        isDnsLabel(namespace) &&
        service === "svc" &&
        cluster.length &&
        cluster.every(isDnsLabel)
      ) {
        return { namespace, domain: cluster.join(".") };
      }
    }
  }
  return undefined;
}

export async function readKubernetesDns(): Promise<KubernetesDns | undefined> {
  try {
    return parseKubernetesDns(await readFile("/etc/resolv.conf", "utf8"));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

export function featureServiceTarget(
  target: string,
  suffix: string,
  dns?: KubernetesDns,
): { readonly url: string; readonly hostname: string } | undefined {
  const url = new URL(target);
  const hostname = url.hostname.replace(/\.$/, "");
  if (hostname === "localhost" || isIP(hostname)) {
    return undefined;
  }
  const [service, namespace, marker, ...domain] = hostname.split(".");
  if (!service || !isDnsLabel(service) || service.endsWith(`-${suffix}`)) {
    return undefined;
  }
  if (url.hostname.endsWith(".") && (marker !== "svc" || !domain.length)) {
    return undefined;
  }

  let clusterName: string;
  if (!namespace && dns) {
    clusterName = `${dns.namespace}.svc.${dns.domain}`;
  } else if (dns && namespace === dns.namespace && !marker) {
    clusterName = `${namespace}.svc.${dns.domain}`;
  } else if (namespace && isDnsLabel(namespace) && marker === "svc") {
    const clusterDomain = domain.length ? domain.join(".") : dns?.domain;
    if (
      !clusterDomain ||
      (dns && clusterDomain !== dns.domain) ||
      !clusterDomain.split(".").every(isDnsLabel)
    ) {
      return undefined;
    }
    clusterName = `${namespace}.svc.${clusterDomain}`;
  } else {
    return undefined;
  }
  const featureService = `${service}-${suffix}`;
  if (!isDnsLabel(featureService)) {
    return undefined;
  }
  url.hostname = `${featureService}${url.hostname.slice(service.length)}`;
  return { url: url.href, hostname: `${featureService}.${clusterName}` };
}
