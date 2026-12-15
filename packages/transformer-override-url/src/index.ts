import type { ChefConfigValues } from "@micro-chef/cli";

function getUrlOverride(name?: string): string | undefined {
  const suffix = name?.trim().toUpperCase().replaceAll("-", "_");

  if (!suffix) {
    return undefined;
  }

  return process.env[`CHEF_OVERRIDE_URL_${suffix}`]?.trim();
}

export function overrideUrls(config: ChefConfigValues): ChefConfigValues {
  const { backends, federation } = config;
  const updated = { ...config };

  if (backends) {
    updated.backends = backends.map((backend) => {
      const to = getUrlOverride(backend.attributes?.name);

      return to ? { ...backend, to } : backend;
    });
  }

  if (federation !== false && federation?.remotes) {
    const remotes = federation.remotes.map((remote) => {
      if (typeof remote === "string") {
        return remote;
      }

      const entry = getUrlOverride(remote.attributes?.name);

      return entry ? { ...remote, entry } : remote;
    });

    updated.federation = { ...federation, remotes };
  }

  return updated;
}
