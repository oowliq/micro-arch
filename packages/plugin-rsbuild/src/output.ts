import { lstatSync, realpathSync } from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";
import { ArchError } from "@micro-arch/core";
// Resolve existing ancestors too: output itself often does not exist yet.
function resolveCanonicalPath(path: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
    try {
      if (lstatSync(path).isSymbolicLink()) {
        throw new ArchError("Invalid output.dir: dangling symbolic link");
      }
    } catch (statError) {
      if ((statError as NodeJS.ErrnoException).code !== "ENOENT") {
        throw statError;
      }
    }
    const parent = dirname(path);
    if (parent === path) {
      throw error;
    }
    return resolve(resolveCanonicalPath(parent), basename(path));
  }
}
export function validateOutputDirectory(
  root: string,
  output: string,
  entry?: string,
): void {
  const realRoot = resolveCanonicalPath(resolve(root));
  const realOutput = resolveCanonicalPath(resolve(root, output));
  const relativeOutputPath = relative(realRoot, realOutput);
  if (
    !relativeOutputPath ||
    relativeOutputPath === ".." ||
    relativeOutputPath.startsWith(`..${sep}`) ||
    isAbsolute(relativeOutputPath)
  ) {
    throw new ArchError(
      "Invalid output.dir: must resolve to a subdirectory of root",
    );
  }
  if (entry) {
    const relativeEntryPath = relative(
      realOutput,
      resolveCanonicalPath(resolve(root, entry)),
    );
    if (
      !relativeEntryPath ||
      (!relativeEntryPath.startsWith(`..${sep}`) &&
        relativeEntryPath !== ".." &&
        !isAbsolute(relativeEntryPath))
    ) {
      throw new ArchError("Invalid output.dir: contains the source entry");
    }
  }
}
