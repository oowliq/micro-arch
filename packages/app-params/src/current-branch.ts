import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { promisify } from "node:util";

export async function currentBranch(root: string): Promise<string> {
  const args = ["branch", "--show-current"];
  const require = createRequire(resolve(root, "package.json"));
  let modulePath: string;
  try {
    modulePath = require.resolve("simple-git");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "MODULE_NOT_FOUND") {
      throw error;
    }
    const { stdout } = await promisify(execFile)("git", args, { cwd: root });
    return stdout.trim() || "develop";
  }

  const { simpleGit } = require(modulePath);
  const branch: string = await simpleGit(root).raw(args);
  return branch.trim() || "develop";
}
