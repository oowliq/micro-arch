import { resolve } from 'node:path';
import { ArchError, type ArchPlugin, type ConfigContext } from '@micro-arch/core';
import type { RsbuildOptions } from '@micro-arch/rsbuild';
import type { FederationOptions } from '@micro-arch/federation';
export interface ArchConfig {
  app: { name: string; entry?: string };
  server?: { port?: number; host?: string };
  output?: { dir?: string; assetPrefix?: string };
  federation?: FederationOptions | false;
  plugins?: readonly ArchPlugin[];
  rsbuild?: RsbuildOptions;
}
export interface ResolvedArchConfig {
  app: Readonly<{ name: string; entry: string }>;
  server: Readonly<{ port: number; host: string }>;
  output: Readonly<{ dir: string; assetPrefix: string }>;
  federation: FederationOptions | false;
  rsbuild: RsbuildOptions;
}
export type ArchConfigExport =
  ArchConfig | ((context: ConfigContext) => ArchConfig | Promise<ArchConfig>);
export function defineConfig<T extends ArchConfigExport>(config: T): T {
  return config;
}
const bad = (path: string): never => {
  throw new ArchError(`Invalid arch.config.ts field: ${path}`);
};
function object(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad(path);
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: string[], path: string) {
  for (const k of Object.keys(value)) if (!allowed.includes(k)) bad(`${path}.${k}`);
}
function string(value: unknown, path: string) {
  if (typeof value !== 'string' || !value.trim()) bad(path);
}
export function validateConfig(value: unknown): asserts value is ArchConfig {
  const c = object(value, 'config');
  keys(c, ['app', 'server', 'output', 'federation', 'plugins', 'rsbuild'], 'config');
  const app = object(c.app, 'app');
  keys(app, ['name', 'entry'], 'app');
  string(app.name, 'app.name');
  if (!/^[A-Za-z_$][\w$-]*$/.test(app.name as string)) bad('app.name');
  if (app.entry !== undefined) string(app.entry, 'app.entry');
  if (c.server !== undefined) {
    const s = object(c.server, 'server');
    keys(s, ['port', 'host'], 'server');
    if (
      s.port !== undefined &&
      (!Number.isInteger(s.port) || Number(s.port) < 1 || Number(s.port) > 65535)
    )
      bad('server.port');
    if (s.host !== undefined) string(s.host, 'server.host');
  }
  if (c.output !== undefined) {
    const o = object(c.output, 'output');
    keys(o, ['dir', 'assetPrefix'], 'output');
    for (const k of Object.keys(o)) if (o[k] !== undefined) string(o[k], `output.${k}`);
  }
  if (c.federation !== undefined && c.federation !== false) {
    const f = object(c.federation, 'federation');
    keys(f, ['exposes', 'remotes', 'shared'], 'federation');
    for (const key of ['exposes', 'remotes'])
      if (f[key] !== undefined) {
        for (const [k, v] of Object.entries(object(f[key], `federation.${key}`))) {
          string(v, `federation.${key}.${k}`);
          if (key === 'exposes' && !k.startsWith('./')) bad(`federation.exposes.${k}`);
        }
      }
    if (f.shared !== undefined) {
      if (Array.isArray(f.shared)) {
        if (f.shared.some((v) => typeof v !== 'string')) bad('federation.shared');
      } else object(f.shared, 'federation.shared');
    }
  }
  if (c.plugins !== undefined && !Array.isArray(c.plugins)) bad('plugins');
  if (c.rsbuild !== undefined) {
    const r = object(c.rsbuild, 'rsbuild');
    keys(r, ['configure'], 'rsbuild');
    if (r.configure !== undefined && typeof r.configure !== 'function') bad('rsbuild.configure');
  }
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) freeze(v);
    Object.freeze(value);
  }
  return value;
}
export function resolveArchConfig(
  input: ArchConfig,
  overrides: Readonly<Record<string, unknown>>,
  context: ConfigContext,
): ResolvedArchConfig {
  validateConfig(input);
  const candidate: ArchConfig = {
    ...input,
    server: { ...input.server },
    output: { ...input.output },
  };
  for (const key of ['port', 'host'] as const)
    if (overrides[key] !== undefined)
      (candidate.server as Record<string, unknown>)[key] = overrides[key];
  if (overrides['out-dir'] !== undefined) candidate.output!.dir = overrides['out-dir'] as string;
  validateConfig(candidate);
  const outputDir = resolve(context.root, candidate.output?.dir ?? 'dist');
  if (
    outputDir === resolve(context.root) ||
    outputDir === resolve(context.root, '..') ||
    !outputDir.startsWith(resolve(context.root) + '/')
  )
    bad('output.dir (must be a subdirectory of root)');
  return freeze({
    app: {
      name: input.app.name,
      entry: resolve(context.root, input.app.entry ?? './src/index.ts'),
    },
    server: { port: candidate.server?.port ?? 3000, host: candidate.server?.host ?? 'localhost' },
    output: { dir: outputDir, assetPrefix: candidate.output?.assetPrefix ?? 'auto' },
    federation:
      input.federation === false
        ? false
        : {
            exposes: { ...input.federation?.exposes },
            remotes: { ...input.federation?.remotes },
            shared: structuredClone(input.federation?.shared ?? {}),
          },
    rsbuild: { ...input.rsbuild },
  });
}
