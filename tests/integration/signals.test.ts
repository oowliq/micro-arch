import { test, expect } from 'bun:test';
import { fixture, start, stop } from './support';
async function running(mode: 'stall' | 'cleanup-fail') {
  const f = await fixture(
    `export default {app:{name:'signals'},plugins:[{id:'signals',apiVersion:1,setup(api){api.commands.register({name:'wait',description:'wait',options:{},load:async()=>({run:async(ctx)=>{const timer=setInterval(()=>{},100);ctx.onDispose(()=>clearInterval(timer));ctx.onDispose(async()=>{${mode === 'stall' ? 'await new Promise(()=>{});' : "throw new Error('cleanup');"}});console.log('READY');await new Promise(resolve=>ctx.signal.addEventListener('abort',resolve,{once:true}));}})});}}]};`,
  );
  const p = start(f.root, ['wait']);
  await Bun.sleep(200);
  return { f, p };
}
test('second signal ends stalled cleanup promptly', async () => {
  const { f, p } = await running('stall');
  try {
    p.p.kill('SIGINT');
    await Bun.sleep(100);
    const then = Date.now();
    const result = await stop(p, 'SIGTERM');
    expect(result.code).toBe(130);
    expect(Date.now() - then).toBeLessThan(2000);
  } finally {
    if (p.p.exitCode === null) p.p.kill('SIGKILL');
    await f.close();
  }
}, 10000);
test('shutdown timeout bounds a stuck disposer', async () => {
  const { f, p } = await running('stall');
  try {
    const then = Date.now();
    const result = await stop(p);
    expect(result.code).toBe(143);
    expect(Date.now() - then).toBeGreaterThan(4500);
    expect(Date.now() - then).toBeLessThan(6200);
  } finally {
    if (p.p.exitCode === null) p.p.kill('SIGKILL');
    await f.close();
  }
}, 10000);
