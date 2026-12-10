import { afterEach, expect, test } from "bun:test";
import {
  ModuleFederation,
  registerGlobalPlugins,
  resetFederationGlobalInfo,
} from "@module-federation/runtime-core";
import { createFeatureRuntimePlugin } from "../src/runtime-plugin";

const base =
  "https://apps.example.com/feature-42/demo-shell/__chef/feature-proxy/";
afterEach(() => resetFederationGlobalInfo());

test("global plugin routes future child runtimes and snapshot dependencies through the entry point", async () => {
  const plugin = createFeatureRuntimePlugin(base, "/feature-42");
  registerGlobalPlugins([plugin]);
  const child = new ModuleFederation({
    name: "demo_a",
    remotes: [
      { name: "demo_b", entry: "/feature-42/demo-b/mf-manifest.json?q=1" },
      { name: "demo_c", entry: "/demo-c/mf-manifest.json" },
      {
        name: "external",
        entry: "https://cdn.example.com/remote/mf-manifest.json",
      },
    ],
  });
  expect(
    child.options.remotes.map((remote) => "entry" in remote && remote.entry),
  ).toEqual([
    `${base}L2RlbW8tYg/mf-manifest.json?q=1`,
    `${base}L2RlbW8tYw/mf-manifest.json`,
    "https://cdn.example.com/remote/mf-manifest.json",
  ]);
  const snapshot = {
    version: `${base}L2RlbW8tYQ/mf-manifest.json`,
    buildVersion: "1",
    remoteTypesZip: "",
    shared: [],
    consumerList: [],
    remotesInfo: { demo_b: { matchedVersion: "/demo-b/mf-manifest.json" } },
  };
  await child.snapshotHandler.hooks.lifecycle.loadRemoteSnapshot.emit({
    options: child.options,
    moduleInfo: { name: "demo_a", entry: snapshot.version },
    remoteSnapshot: snapshot,
    from: "manifest",
  });
  expect(snapshot.remotesInfo.demo_b.matchedVersion).toBe(
    `${base}L2RlbW8tYg/mf-manifest.json`,
  );
  child.registerRemotes([
    { name: "nested", entry: `${base}L2RlbW8tYg/mf-manifest.json` },
  ]);
  expect(
    child.options.remotes.find((remote) => remote.name === "nested"),
  ).toMatchObject({ entry: `${base}L2RlbW8tYg/mf-manifest.json` });
});

test("runtime leaves foreign origins, direct entries and local service routes untouched", () => {
  const entries = [
    "https://cdn.example.com/remote/mf-manifest.json",
    "/demo-a/remoteEntry.js",
    "/feature-42/demo-shell/__chef/apps/demo-a/assets/mf-manifest.json",
  ];
  const host = new ModuleFederation({
    name: "demo_shell",
    plugins: [createFeatureRuntimePlugin(base, "/feature-42")],
    remotes: entries.map((entry, index) => ({
      name: `remote_${index}`,
      entry,
    })),
  });
  expect(
    host.options.remotes.map((remote) => "entry" in remote && remote.entry),
  ).toEqual(entries);
});
