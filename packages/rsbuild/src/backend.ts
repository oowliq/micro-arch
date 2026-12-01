import type {RsbuildPlugin} from '@rsbuild/core';
import {ArchError} from '@micro-arch/core';
import type {RsbuildConfig,BuildContext} from './config.js';
import {rsbuildConfigPoint} from './extension.js';
export async function composeConfig(ctx:BuildContext):Promise<RsbuildConfig>{
 const {loadEnv}=await import('@rsbuild/core');
 const env=loadEnv({cwd:ctx.root,mode:ctx.mode,prefixes:['PUBLIC_'],processEnv:Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined))});
 const mode=ctx.mode==='development'||ctx.mode==='production'?ctx.mode:ctx.command==='dev'?'development':'production';
 let config:RsbuildConfig={mode,root:ctx.root,source:{entry:{index:ctx.config.app.entry},define:env.publicVars},output:{distPath:{root:ctx.config.output.dir},assetPrefix:ctx.config.output.assetPrefix},server:{port:ctx.config.server.port,host:ctx.config.server.host,strictPort:true,cors:{origin:[]}},plugins:[]};
 config=await ctx.registry.apply(rsbuildConfigPoint,config,ctx);
 const flatten=async(plugins:RsbuildConfig['plugins']):Promise<RsbuildPlugin[]>=>{const out:RsbuildPlugin[]=[];for(const item of plugins??[]){const p=await item;if(Array.isArray(p))out.push(...await flatten(p));else if(p)out.push(p as RsbuildPlugin);}return out;};
 const initialPlugins=await flatten(config.plugins);config.plugins=initialPlugins;
 const protectedPlugins=initialPlugins.filter(p=>p.name==='rsbuild:module-federation-enhanced');
 const configured=await ctx.config.rsbuild.configure?.(config,ctx);if(configured)config=configured;
 if(config.root!==ctx.root)throw new ArchError('rsbuild.configure changed protected root');
 if(config.mode!==mode)throw new ArchError('rsbuild.configure changed protected mode');
 if(config.server?.strictPort!==true)throw new ArchError('rsbuild.configure must preserve server.strictPort');
 for(const field of ['port','host']as const)if(ctx.overrides[field]!==undefined&&config.server?.[field]!==ctx.overrides[field])throw new ArchError(`rsbuild.configure changed CLI ${field}`);
 if(ctx.overrides['out-dir']!==undefined&&(typeof config.output?.distPath==='string'?config.output.distPath:config.output?.distPath?.root)!==ctx.config.output.dir)throw new ArchError('rsbuild.configure changed CLI out-dir');
 const finalPlugins=await flatten(config.plugins);config.plugins=finalPlugins;
 for(const plugin of protectedPlugins){const all=finalPlugins.filter(p=>p.name===plugin.name);if(all.length!==1||all[0]!==plugin)throw new ArchError('rsbuild.configure removed or duplicated managed federation plugin');}
 return config;
}
export async function createBackend(ctx:BuildContext){
 const config=await composeConfig(ctx);const {createRsbuild}=await import('@rsbuild/core');
 const rs=await createRsbuild({cwd:ctx.root,callerName:'micro-arch',config});
 let close:(()=>Promise<void>)|undefined;
 return {
  async build(){const result=await rs.build();close=result.close;},
  async startDev(){const result=await rs.startDevServer();close=()=>result.server.close();return result;},
  async preview(){const result=await rs.preview();close=()=>result.server.close();return result;},
  async close(){const fn=close;close=undefined;await fn?.();},
 };
}
