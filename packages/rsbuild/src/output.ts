import { lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { ArchError } from '@micro-arch/core';
// Resolve existing ancestors too: output itself often does not exist yet.
function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    try {
      if (lstatSync(path).isSymbolicLink())
        throw new ArchError('Invalid output.dir: dangling symbolic link');
    } catch (statError) {
      if ((statError as NodeJS.ErrnoException).code !== 'ENOENT') throw statError;
    }
    const parent = dirname(path);
    if (parent === path) throw error;
    return resolve(canonical(parent), basename(path));
  }
}
export function validateOutputDirectory(root: string, output: string, entry?: string): void {
  const realRoot = canonical(resolve(root));
  const realOutput = canonical(resolve(root, output));
  const inside = relative(realRoot, realOutput);
  if (!inside || inside === '..' || inside.startsWith('..' + sep) || isAbsolute(inside))
    throw new ArchError('Invalid output.dir: must resolve to a subdirectory of root');
  if (entry) {
    const source = relative(realOutput, canonical(resolve(root, entry)));
    if (!source || (!source.startsWith('..' + sep) && source !== '..' && !isAbsolute(source)))
      throw new ArchError('Invalid output.dir: contains the source entry');
  }
}
