import { expect, test } from "bun:test";
import {
  isReadOnlyRemotePath,
  isRemoteProxyEntry,
  isRemoteProxyManifest,
  remoteProxyPaths,
  remoteServerPath,
} from "../src/federation";

test("compiler proxy paths agree with runtime entries and nested manifest discovery", () => {
  for (const withServer of [true, false]) {
    const { assets, server } = remoteProxyPaths("demo-app", withServer);
    const entry = `${assets}custom.json`;
    expect(isRemoteProxyEntry(`${entry}?v=2`)).toBe(true);

    for (const base of ["", "/feature/shell", "/__chef/apps/parent/server"]) {
      expect(isRemoteProxyManifest(base + entry)).toBe(true);
      expect(isReadOnlyRemotePath(base + assets)).toBe(!withServer);
      expect(remoteServerPath(base + assets)).toBe(base + (server ?? assets));
    }
  }
});

test("feature gateway and ordinary deployment paths stay outside the remote proxy", () => {
  for (const entry of [
    "/__chef/feature-proxy/L2RlbW8/mf-manifest.json",
    "/demo-app/mf-manifest.json",
  ]) {
    expect(isRemoteProxyEntry(entry)).toBe(false);
    expect(isRemoteProxyManifest(entry)).toBe(false);
  }
});
