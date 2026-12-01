import {test,expect} from 'bun:test';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';
const bin=resolve('packages/micro-arch/dist/bin.js');
async function run(args:string[],cwd:string){const p=Bun.spawn([process.execPath,bin,...args],{cwd,stdout:'pipe',stderr:'pipe'});return {code:await p.exited,out:await new Response(p.stdout).text(),err:await new Response(p.stderr).text()};}
test('global help bypasses broken config; project command and help load lazily',async()=>{
 const root=await mkdtemp(join(tmpdir(),'arch cli '));
 try{
 await writeFile(join(root,'arch.config.ts'),"throw new Error('config executed');");
 expect((await run(['--help'],root)).code).toBe(0);expect((await run(['--version'],root)).code).toBe(0);
 const marker=join(root,'handler-loaded');
 await writeFile(join(root,'command.ts'),`await Bun.write(${JSON.stringify(marker)},'yes'); export async function run(ctx,options){ console.log(ctx.config.app.name+':'+options.count); }`);
 await writeFile(join(root,'arch.config.ts'),`export default {app:{name:'fixture'},plugins:[{id:'test',apiVersion:1,setup(api){api.commands.register({name:'diagnostics',description:'custom diagnostic',options:{count:{type:'number',default:3}},load:()=>import('./command.ts')});}}]};`);
 expect((await run(['diagnostics','--help'],root)).out).toContain('--count');expect(await Bun.file(marker).exists()).toBe(false);
 expect((await run(['help','--project'],root)).out).toContain('diagnostics');
 const result=await run(['diagnostics','--count','7'],root);expect(result.code).toBe(0);expect(result.out).toContain('fixture:7');
 expect((await run(['diagnostics','--wat'],root)).code).toBe(2);
 expect((await run(['does-not-exist'],root)).code).toBe(2);
 }finally{await rm(root,{recursive:true,force:true});}
});
