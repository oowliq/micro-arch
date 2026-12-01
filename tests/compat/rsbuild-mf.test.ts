import { test, expect } from 'bun:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Import through owning workspace packages: no hoisted backend dependency assumed.
const rsPath = new URL(
  '../../packages/rsbuild/node_modules/@rsbuild/core/dist/index.js',
  import.meta.url,
).pathname;
const mfPath = new URL(
  '../../packages/federation/node_modules/@module-federation/rsbuild-plugin/dist/index.js',
  import.meta.url,
).pathname;
test('Bun can build MF manifest and start/close dev and preview', async () => {
  const root = await mkdtemp(join(tmpdir(), 'arch-compat-'));
  try {
    await writeFile(join(root, 'index.ts'), 'export const value = 42;');
    const { createRsbuild } = await import(rsPath);
    const { pluginModuleFederation } = await import(mfPath);
    const rs = await createRsbuild({
      cwd: root,
      config: {
        source: { entry: { index: join(root, 'index.ts') } },
        server: { port: 31981, strictPort: true, host: '127.0.0.1', cors: { origin: [] } },
        plugins: [
          pluginModuleFederation({
            name: 'compat',
            exposes: { './value': './index.ts' },
            manifest: true,
            dts: false,
          }),
        ],
      },
    });
    await rs.build();
    expect(await Bun.file(join(root, 'dist/mf-manifest.json')).exists()).toBe(true);
    const preview = await rs.preview();
    try {
      expect((await fetch('http://127.0.0.1:31981/mf-manifest.json')).ok).toBe(true);
    } finally {
      await preview.server.close();
    }
    const dev = await rs.startDevServer();
    try {
      expect((await fetch('http://127.0.0.1:31981/mf-manifest.json')).ok).toBe(true);
    } finally {
      await dev.server.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
