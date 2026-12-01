import { chmod } from 'node:fs/promises';
for (const name of ['core', 'cli', 'rsbuild', 'federation', 'micro-arch']) {
  const p = Bun.spawn(['pnpm', 'exec', 'tsc', '-p', `packages/${name}/tsconfig.json`], {
    stdout: 'inherit',
    stderr: 'inherit',
  });
  if (await p.exited) process.exit(1);
}
await chmod('packages/micro-arch/dist/bin.js', 0o755);
