import { test, expect } from 'bun:test';
import { resolveArchConfig, validateConfig } from '../src/config';
const ctx = { root: '/tmp/arch root', command: 'build', mode: 'production' };
test('config applies defaults and explicit overrides without undefined erasure', () => {
  const c = resolveArchConfig(
    { app: { name: 'catalog' }, server: { port: 4000 } },
    { port: 5000, host: undefined },
    ctx,
  );
  expect(c.server).toEqual({ port: 5000, host: 'localhost' });
  expect(c.app.entry).toBe('/tmp/arch root/src/index.ts');
  expect(c.output.dir).toBe('/tmp/arch root/dist');
  expect(c.federation).toEqual({ exposes: {}, remotes: {}, shared: {} });
  expect(Object.isFrozen(c.server)).toBe(true);
});
test('config rejects unknown keys, invalid types, names, ports and paths', () => {
  for (const c of [
    { app: { name: 'x' }, typo: true },
    { app: { name: 'bad name' } },
    { app: { name: 'x' }, server: { port: 0 } },
    { app: { name: 'x' }, server: { port: Infinity } },
    { app: { name: 'x' }, output: { dir: '' } },
    { app: { name: 'x' }, federation: { remotes: { x: 4 } } },
  ])
    expect(() => validateConfig(c)).toThrow();
  expect(() => validateConfig({ app: { name: 'x' }, server: { port: '3000' } })).toThrow(
    /server.port/,
  );
});
test('federation false and custom output remain explicit', () => {
  const c = resolveArchConfig(
    { app: { name: 'x', entry: './client/main.ts' }, federation: false },
    { 'out-dir': 'build' },
    ctx,
  );
  expect(c.federation).toBe(false);
  expect(c.output.dir).toBe('/tmp/arch root/build');
  expect(c.app.entry).toBe('/tmp/arch root/client/main.ts');
});
