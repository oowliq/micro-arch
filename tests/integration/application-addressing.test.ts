import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fixture, ready, start, stop } from "./support";

const runtime = JSON.stringify(resolve("packages/runtime/dist/index.js"));

test("one root build serves managed HTML assets behind application and deployment prefixes", async () => {
  const project = await fixture(
    `export default { app:{scope:"demo",name:"address"}, federation:false, server:{host:"127.0.0.1",port:32530}, rsbuild:{configure(config){config.html={tags:[{tag:"script",attrs:{src:"/unrelated.js"},publicPath:false}]}}}} `,
    `import { appUrl } from ${runtime}; document.body.textContent=appUrl('/backend-env');`,
    `export default { configure(app){ app.get('/backend-env',()=> 'own server'); } };`,
  );
  let running: ReturnType<typeof start> | undefined;
  try {
    const built = await start(project.root, ["build"]).result();
    expect(built.code, built.err).toBe(0);
    const original = await readFile(
      join(project.root, "dist/index.html"),
      "utf8",
    );
    for (const [prefix, feature] of [
      ["", ""],
      ["/demo-app", ""],
      ["/demo-app", "/feature-42"],
    ]) {
      running = start(project.root, ["preview"], {
        CHEF_APP_PREFIX: prefix,
        CHEF_DEPLOYMENT_PREFIX: feature,
      });
      await ready(32530, running);
      const html = await (await fetch("http://127.0.0.1:32530/")).text();
      expect(html).toContain(`src="${feature}${prefix}/static/js/`);
      expect(html).toContain('src="/unrelated.js"');
      expect(
        await (await fetch("http://127.0.0.1:32530/backend-env")).text(),
      ).toBe("own server");
      await stop(running);
      running = undefined;
    }
    expect(await readFile(join(project.root, "dist/index.html"), "utf8")).toBe(
      original,
    );
  } finally {
    if (running) {
      await stop(running);
    }
    await project.close();
  }
}, 30000);

test("shared application runtime is rejected before compilation including native overrides", async () => {
  for (const native of [false, true]) {
    const project =
      await fixture(`import {PLUGIN_NAME} from ${JSON.stringify(resolve("packages/plugin-module-federation/node_modules/@module-federation/rsbuild-plugin/dist/index.js"))}; export default {app:{scope:'demo',name:'shared'},federation:{shared:${native ? "{}" : JSON.stringify({ "@micro-chef/runtime": { singleton: true } })}},
      ${native ? `rsbuild:{configure(config){config.plugins.push({name:'native-shared',setup(api){api.onBeforeCreateCompiler(({bundlerConfigs})=>{for(const cfg of bundlerConfigs){const mf=cfg.plugins.find(plugin=>plugin&&plugin.name===PLUGIN_NAME);mf._options.shared={'@micro-chef/runtime':{singleton:true}};}})}})}}` : ""}};`);
    try {
      const result = await start(project.root, ["build"]).result();
      expect(result.code).not.toBe(0);
      expect(result.err).toContain("@micro-chef/runtime");
    } finally {
      await project.close();
    }
  }
});
