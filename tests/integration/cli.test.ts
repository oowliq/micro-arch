import { test, expect } from 'bun:test';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const bin = resolve('packages/micro-arch/dist/bin.js');
async function run(args: string[], cwd: string) {
  const p = Bun.spawn([process.execPath, '--no-env-file', bin, ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return {
    code: await p.exited,
    out: await new Response(p.stdout).text(),
    err: await new Response(p.stderr).text(),
  };
}
test('global help bypasses broken config; project command and help load lazily', async () => {
  const root = await mkdtemp(join(tmpdir(), 'arch cli '));
  try {
    await writeFile(join(root, 'arch.config.ts'), "throw new Error('config executed');");
    expect((await run(['--help'], root)).code).toBe(0);
    expect((await run(['--version'], root)).code).toBe(0);
    const marker = join(root, 'handler-loaded');
    await writeFile(
      join(root, 'command.ts'),
      `await Bun.write(${JSON.stringify(marker)},'yes'); export async function run(ctx,options){ console.log(ctx.config.app.name+':'+options.count); }`,
    );
    await writeFile(
      join(root, 'arch.config.ts'),
      `export default {app:{name:'fixture'},plugins:[{id:'test',apiVersion:1,setup(api){api.commands.register({name:'diagnostics',description:'custom diagnostic',options:{count:{type:'number',default:3}},load:()=>import('./command.ts')});}}]};`,
    );
    expect((await run(['diagnostics', '--help'], root)).out).toContain('--count');
    expect(await Bun.file(marker).exists()).toBe(false);
    expect((await run(['help', '--project'], root)).out).toContain('diagnostics');
    const result = await run(['diagnostics', '--count', '7'], root);
    expect(result.code).toBe(0);
    expect(result.out).toContain('fixture:7');
    expect((await run(['diagnostics', '--wat'], root)).code).toBe(2);
    expect((await run(['does-not-exist'], root)).code).toBe(2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('project commands stay lazy and resolve explicit root independently of cwd', async () => {
  const root = await mkdtemp(join(tmpdir(), 'arch other root '));
  try {
    await mkdir(join(root, 'config'));
    await writeFile(
      join(root, 'config/custom.ts'),
      `export default async ({root,mode}) => ({app:{name:'rooted'},plugins:[{id:'lazy',apiVersion:1,setup(api){api.commands.register({name:'inspect',description:'inspect',options:{},load:async()=>({run:async(ctx)=>{if(Object.keys(require.cache).some(k=>k.includes('/@rsbuild/core/')||k.includes('/@module-federation/rsbuild-plugin/')))throw new Error('Backend imported');console.log(ctx.config.app.entry);console.log(mode);}})});}}]});`,
    );
    const result = await run(
      ['--root', root, '--config', 'config/custom.ts', 'inspect', '--mode', 'staging'],
      tmpdir(),
    );
    expect(result.code).toBe(0);
    expect(result.out).toContain(join(root, 'src/index.ts'));
    expect(result.out).toContain('staging');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
