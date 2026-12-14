import { expect, test } from "bun:test";
import { createRemoteManifestRegistry } from "../src/remote-manifest";
import type { ResourceProxy } from "../src/types";

const parent = {
  name: "@demo/a",
  upstream: "https://apps.test/demo-a/mf-manifest.json",
  prefix: "/host/__chef/apps/demo-a/assets/",
  server: {
    prefix: "/host/__chef/apps/demo-a/server/",
    publicPath: "/demo-a",
    credentials: true,
  },
} satisfies ResourceProxy;

function manifest(entry: string, name = "b") {
  return {
    remotes: [
      {
        alias: `@demo/${name}`,
        federationContainerName: `demo_${name}`,
        entry,
      },
    ],
  };
}

test("discovery is idempotent for duplicate exposes and cycles and protects the local app", () => {
  const registry = createRemoteManifestRegistry(
    [parent],
    "@demo/host",
    "/host",
  );
  const child = manifest("/demo-b/mf-manifest.json?v=2");
  registry.discover({ remotes: [...child.remotes, ...child.remotes] }, parent);
  registry.discover(child, parent);
  registry.discover(manifest("/demo-b/mf-manifest.json?v=3"), parent);
  expect(registry.remotes).toHaveLength(2);
  expect(registry.remotes[1]).toMatchObject({
    upstream: "https://apps.test/demo-b/mf-manifest.json?v=2",
    server: { publicPath: "/demo-b", credentials: true },
  });
  registry.discover(
    manifest("/demo-a/mf-manifest.json", "a"),
    registry.remotes[1],
  );
  registry.discover(manifest("/host/mf-manifest.json", "host"), parent);
  expect(registry.remotes).toHaveLength(2);
});

test("local container detection preserves distinct names and handles numeric scopes", () => {
  const registry = createRemoteManifestRegistry([parent], "@demo/host");
  registry.discover(
    {
      remotes: [
        {
          federationContainerName: "_demo_host",
          entry: "/other/mf-manifest.json",
        },
      ],
    },
    parent,
  );
  expect(registry.remotes).toHaveLength(2);
  const numeric = createRemoteManifestRegistry([parent], "@2demo/host");
  numeric.discover(
    {
      remotes: [
        {
          federationContainerName: "_2demo_host",
          entry: "/local/mf-manifest.json",
        },
      ],
    },
    parent,
  );
  expect(numeric.remotes).toHaveLength(1);
});

test("manifest conflicts are atomic and do not replace routes or credential policies", () => {
  const registry = createRemoteManifestRegistry([parent]);
  registry.discover(manifest("/demo-b/mf-manifest.json"), parent);
  for (const alternate of [
    { ...parent, upstream: "https://other.test/demo-a/mf-manifest.json" },
    { ...parent, server: { ...parent.server, credentials: false } },
  ]) {
    expect(() =>
      registry.discover(
        {
          remotes: [
            ...manifest("/demo-c/mf-manifest.json", "c").remotes,
            ...manifest("/demo-b/mf-manifest.json").remotes,
          ],
        },
        alternate,
      ),
    ).toThrow("один публичный путь");
    expect(registry.remotes).toHaveLength(2);
    expect(registry.remotes[1].upstream).toBe(
      "https://apps.test/demo-b/mf-manifest.json",
    );
  }
});

test("explicit remote paths retain their upstream and credentials", () => {
  const registry = createRemoteManifestRegistry([parent]);
  registry.discover(manifest("/demo-a/mf-manifest.json", "a"), {
    ...parent,
    upstream: "https://other.test/demo-c/mf-manifest.json",
  });
  expect(registry.remotes).toEqual([parent]);
});

test("an explicit remote retains ownership of its entire public mount", () => {
  const explicit = {
    ...parent,
    upstream: "https://explicit.test/remote/mf-manifest.json",
    server: { ...parent.server, publicPath: "/explicit", credentials: false },
  };
  const registry = createRemoteManifestRegistry([parent, explicit]);
  registry.discover(manifest("/explicit/child/mf-manifest.json"), parent);
  expect(registry.remotes).toEqual([parent, explicit]);
});

test("discovery ignores direct URLs and version-only remotes", () => {
  const registry = createRemoteManifestRegistry([parent]);
  for (const entry of [
    "https://other.test/b/mf-manifest.json",
    "//other.test/b/mf-manifest.json",
  ]) {
    registry.discover(manifest(entry), parent);
  }
  registry.discover(
    { remotes: [{ federationContainerName: "demo_b", version: "1" }] },
    parent,
  );
  registry.discover({ metaData: { publicPath: "auto" } }, parent);
  expect(registry.remotes).toEqual([parent]);
});

test("another dev server keeps ownership of its existing Chef proxy entries", () => {
  const registry = createRemoteManifestRegistry([parent]);
  for (const entry of [
    "/__chef/apps/demo-b/assets/mf-manifest.json",
    "/nested/__chef/apps/demo-b/assets/mf-manifest.json?v=2",
    "/__chef/remotes/demo-b/mf-manifest.json",
  ]) {
    registry.discover(manifest(entry), parent);
  }
  expect(registry.remotes).toEqual([parent]);
});

test("nested Chef manifests use the owner's server mount and preserve outer prefixes", () => {
  const owner = {
    ...parent,
    upstream:
      "https://apps.test/feature/shell/__chef/apps/demo-a/assets/custom.json",
  };
  const registry = createRemoteManifestRegistry([owner]);
  for (const entry of [
    "/__chef/apps/demo-b/assets/child.json",
    "/nested/__chef/remotes/demo-b/child.json",
  ]) {
    registry.discover(manifest(entry), owner);
    const target = new URL(
      `https://apps.test/feature/shell/__chef/apps/demo-a/server${entry}`,
    );
    expect(registry.isManifest(target)).toBe(true);
    expect(registry.isManifest(new URL(entry.slice(1), owner.upstream))).toBe(
      false,
    );
  }
  expect(registry.remotes).toEqual([owner]);
});

test("invalid dependencies cannot claim the root, local mount or reserved paths", () => {
  const registry = createRemoteManifestRegistry(
    [parent],
    "@demo/host",
    "/host",
  );
  for (const entry of [
    "/mf-manifest.json",
    "/host/mf-manifest.json",
    "/host/child/mf-manifest.json",
    "/__chef/internal/mf-manifest.json",
    "/__chef/apps/demo-b/server/mf-manifest.json",
    "/__chef/apps/demo-b/assets/deeper/mf-manifest.json",
    "/__chef/remotes/demo-b/remoteEntry.js",
    "/%5f_chef/internal/mf-manifest.json",
    "/%68ost/mf-manifest.json",
    "/demo-b/../mf-manifest.json",
    "/demo-b/%2e%2e/mf-manifest.json",
    "/demo-b/%2f../mf-manifest.json",
    "/demo-b/%/mf-manifest.json",
    "/demo-b\\other/mf-manifest.json",
    "/demo-b/remoteEntry.js",
    "/demo-b/mf-manifest.json#fragment",
  ]) {
    expect(() => registry.discover(manifest(entry), parent)).toThrow();
    expect(registry.remotes).toEqual([parent]);
  }
  for (const invalid of [null, [], { remotes: {} }, { remotes: [null] }]) {
    expect(() => registry.discover(invalid, parent)).toThrow(
      "список зависимостей",
    );
  }
});
