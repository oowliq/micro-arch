import { test, expect } from 'bun:test';
import { createRegistry } from '@micro-arch/core';
import { composeConfig } from '../src/backend';
const ctx = (extra: object = {}): import('../src/config').BuildContext => ({
  root: '/tmp/app',
  command: 'build',
  mode: 'production',
  app: { name: 'x' },
  config: {
    app: { name: 'x', entry: '/tmp/app/src/index.ts' },
    server: { port: 3000, host: 'localhost' },
    output: { dir: '/tmp/app/dist', assetPrefix: 'auto' },
    rsbuild: {},
  },
  signal: new AbortController().signal,
  logger: console,
  onDispose() {},
  registry: createRegistry(),
  overrides: {},
  ...extra,
});
test('backend maps strict port, production mode and public env only', async () => {
  const c = await composeConfig(ctx());
  expect(c.server?.strictPort).toBe(true);
  expect(c.server?.cors).toEqual({ origin: [] });
  expect(c.mode).toBe('production');
});
test('configure cannot override explicit port or root', async () => {
  const c = ctx();
  c.overrides = { port: 3000 };
  c.config.rsbuild.configure = (config) => {
    config.server!.port = 4000;
  };
  await expect(composeConfig(c)).rejects.toThrow(/port/);
});

test('configuration callbacks cannot access mutable registry internals', async () => {
  const c = ctx();
  c.config.rsbuild.configure = (_config, context) => {
    expect('registry' in context).toBe(false);
    expect('overrides' in context).toBe(false);
  };
  await composeConfig(c);
});
