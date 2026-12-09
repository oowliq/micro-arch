import { ChefError } from "@micro-chef/core";
import { z } from "zod";
import type { ResourceProxy } from "./types";

// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject path characters normalized by downstream servers.
const invalidSegmentCharacters = /[\\/\u0000-\u001f\u007f]/;

const manifestSchema = z.object({
  remotes: z
    .array(
      z.object({
        alias: z.string().optional(),
        federationContainerName: z.string(),
        entry: z.string().optional(),
        version: z.string().optional(),
      }),
    )
    .optional(),
});

function overlaps(left: string, right: string): boolean {
  return (
    left === right ||
    left.startsWith(`${right}/`) ||
    right.startsWith(`${left}/`)
  );
}

function manifestAddress(url: URL): string {
  return `${url.origin}${url.pathname}`;
}

/** A dev-session registry. Nothing is fetched until the browser requests it. */
export function createRemoteManifestRegistry(
  declared: readonly ResourceProxy[],
  application = "",
  basePath = "",
) {
  const remotes = [...declared];
  const localContainer = application.slice(1).replace(/[/-]/g, "_");
  const localNames = new Set([
    application,
    /^\d/.test(localContainer) ? `_${localContainer}` : localContainer,
  ]);
  const base = basePath.replace(/\/$/, "");
  const explicitRemotes = [...declared].sort(
    (left, right) =>
      (right.server?.publicPath?.length ?? 0) -
      (left.server?.publicPath?.length ?? 0),
  );
  const manifests = new Set(
    declared.map((remote) => manifestAddress(new URL(remote.upstream))),
  );

  function discover(manifest: unknown, parent: ResourceProxy): void {
    const parsed = manifestSchema.safeParse(manifest);
    if (!parsed.success) {
      throw new ChefError(
        "Некорректный список зависимостей манифеста микрофронта",
      );
    }

    const additions: ResourceProxy[] = [];
    const manifestAdditions: URL[] = [];
    const mounts = new Map(
      remotes.map((remote) => [remote.server?.publicPath, remote]),
    );
    for (const dependency of parsed.data.remotes ?? []) {
      const { entry } = dependency;
      if (!entry?.startsWith("/") || entry.startsWith("//")) {
        continue;
      }
      if (
        localNames.has(dependency.federationContainerName) ||
        (dependency.alias && localNames.has(dependency.alias))
      ) {
        continue;
      }

      // Check before URL normalization can hide dot segments or backslashes.
      const path = entry.split(/[?#]/, 1)[0];
      try {
        for (const segment of path.split("/")) {
          const decoded = decodeURIComponent(segment);
          if (
            decoded === "." ||
            decoded === ".." ||
            invalidSegmentCharacters.test(decoded)
          ) {
            throw new Error();
          }
        }
      } catch {
        throw new ChefError(
          "Некорректный путь зависимости в манифесте микрофронта",
        );
      }

      const upstream = new URL(entry, parent.upstream);
      const publicPath = new URL(".", upstream).pathname.replace(/\/$/, "");
      // Another dev server owns these routes, but we must still observe their manifests.
      if (
        /\/__chef\/(?:apps\/[^/]+\/assets|remotes\/[^/]+)\/[^/]+\.json$/.test(
          upstream.pathname,
        )
      ) {
        const owner = new URL(".", parent.upstream);
        // appResourceUrl resolves a nested dev entry through the owner's server mount.
        owner.pathname = owner.pathname.replace(
          /(\/__chef\/apps\/[^/]+\/)assets\/$/,
          "$1server/",
        );
        manifestAdditions.push(new URL(entry.slice(1), owner));
        continue;
      }
      const decodedPath = decodeURIComponent(publicPath);
      if (
        !upstream.pathname.endsWith(".json") ||
        upstream.hash ||
        !publicPath ||
        decodedPath.split("/").includes("__chef") ||
        (base && overlaps(decodedPath, base))
      ) {
        throw new ChefError(
          "Путь зависимости манифеста пересекается с локальным приложением или не поддерживается",
        );
      }
      const explicit = explicitRemotes.find((remote) => {
        const path = remote.server?.publicPath;
        return (
          path && (publicPath === path || publicPath.startsWith(`${path}/`))
        );
      });
      if (explicit?.server?.publicPath) {
        const target = new URL(".", explicit.upstream);
        target.pathname += upstream.pathname.slice(
          explicit.server.publicPath.length + 1,
        );
        manifestAdditions.push(target);
        continue;
      }

      manifestAdditions.push(upstream);

      const existing = mounts.get(publicPath);
      const credentials = parent.server?.credentials ?? false;
      if (existing) {
        const existingUrl = new URL(existing.upstream);
        if (
          existingUrl.origin !== upstream.origin ||
          existingUrl.pathname !== upstream.pathname ||
          existing.server?.credentials !== credentials
        ) {
          throw new ChefError(
            "Зависимости манифестов используют один публичный путь с разными адресами или credentials",
          );
        }
        continue;
      }

      const prefix = `${base}/__chef/discovered/${encodeURIComponent(publicPath)}/`;
      const remote: ResourceProxy = {
        name: publicPath,
        upstream: upstream.href,
        prefix: `${prefix}assets/`,
        server: { prefix: `${prefix}server/`, publicPath, credentials },
      };
      additions.push(remote);
      mounts.set(publicPath, remote);
    }

    // Commit only after every dependency has passed validation.
    remotes.push(...additions);
    for (const upstream of manifestAdditions) {
      manifests.add(manifestAddress(upstream));
    }
  }

  return {
    remotes,
    discover,
    isManifest: (upstream: URL) => manifests.has(manifestAddress(upstream)),
  };
}
