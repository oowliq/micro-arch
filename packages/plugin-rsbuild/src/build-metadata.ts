import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import type { RsbuildPlugin } from "@rsbuild/core";
import type { BuildContext } from "./config";

export const buildMetadataFile = "__chef/meta.json";

const executeFile = promisify(execFile);

async function git(root: string, ...args: string[]): Promise<string | null> {
  try {
    const { stdout } = await executeFile("git", args, {
      cwd: root,
      windowsHide: true,
      timeout: 5000,
    });
    return stdout.trim() || null;
  } catch {
    // Git, история и теги могут отсутствовать в окружении сборки.
    return null;
  }
}

async function readPackageVersion(root: string): Promise<string | null> {
  const file = Bun.file(join(root, "package.json"));
  if (!(await file.exists())) {
    return null;
  }

  const manifest: { version?: unknown } | null = await file.json();
  const version = manifest?.version;
  return typeof version === "string" ? version.trim() || null : null;
}

export function createBuildMetadataPlugin({
  root,
  app,
  mode,
  target,
}: BuildContext): RsbuildPlugin {
  return {
    name: "chef:build-metadata",
    async setup(api) {
      const [version, commitHash] = await Promise.all([
        readPackageVersion(root),
        git(root, "rev-parse", "--verify", "HEAD"),
      ]);
      const gitTag = commitHash
        ? await git(root, "describe", "--tags", "--abbrev=0", commitHash)
        : null;
      const metadata = {
        name: `@${app.scope}/${app.name}`,
        version,
        commitHash,
        gitTag,
        mode,
        target: target ?? "standalone",
      };
      const json = JSON.stringify(metadata, null, 2);

      api.processAssets({ stage: "additional" }, ({ compilation, sources }) => {
        compilation.emitAsset(buildMetadataFile, new sources.RawSource(json));
      });
    },
  };
}
