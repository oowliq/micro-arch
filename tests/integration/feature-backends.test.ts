import { expect, test } from "bun:test";
import { resolve, join } from "node:path";
import { writeFile } from "node:fs/promises";
import { fixture, start, ready, stop } from "./support";

// The preset uses the same package root as MFE proxy; no backend options or module.
test("preset feature module receives Kubernetes target in dev and built server", async () => {
  const module = resolve("packages/server-feature-proxy/dist/index.js");
  let requests = 0;
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      requests++;
      return new Response(request.headers.get("cookie"), {
        headers: { "set-cookie": "session=updated; Path=/; HttpOnly" },
      });
    },
  });
  const project = await fixture(
    `
    import preset from './preset';
    export default {preset,app:{scope:'test',name:'feature-backends'},federation:false,
      basePath:'/demo-shell',dev:{host:'127.0.0.1',port:32145},server:{host:'127.0.0.1',port:32145},
      backends:[{from:'/api',to:${JSON.stringify(upstream.url.origin)}}]};
  `,
    undefined,
    `export default {routes(app,context){return app.get('/context',()=>context.target);}};`,
  );
  try {
    await writeFile(
      join(project.root, "preset.ts"),
      `import {createDefaultPreset} from ${JSON.stringify(resolve("packages/cli/dist/index.js"))};
export default {extends:createDefaultPreset(),server:{modules:[${JSON.stringify(module)}]}};`,
    );
    const built = await start(project.root, [
      "build",
      "--target",
      "kubernetes",
    ]).result();
    expect(built.code, built.err).toBe(0);
    for (const command of ["dev", "preview"]) {
      const process = start(project.root, [command, "--target", "kubernetes"], {
        CHEF_DEPLOYMENT_PREFIX: "/feature-42",
      });
      try {
        await ready(32145, process, "/demo-shell/context");
        expect(
          await (
            await fetch("http://127.0.0.1:32145/demo-shell/context")
          ).text(),
        ).toBe("kubernetes");
        const response = await fetch("http://127.0.0.1:32145/api", {
          headers: { cookie: "session=original" },
        });
        expect(await response.text()).toBe("session=original");
        expect(response.headers.getSetCookie()).toEqual([
          "session=updated; Path=/; HttpOnly",
        ]);
      } finally {
        await stop(process);
      }
      const invalid = await start(
        project.root,
        [command, "--target", "kubernetes"],
        { CHEF_DEPLOYMENT_PREFIX: "/feature/path" },
      ).result();
      expect(invalid.code).not.toBe(0);
      expect(invalid.err).toContain("DNS label");
    }
    expect(requests).toBe(2);
  } finally {
    await project.close();
    await upstream.stop(true);
  }
}, 30000);

test("preset backend resolver is applied by dev and production after local routes", async () => {
  const proxyModule = resolve("packages/plugin-elysia/dist/proxy.js");
  const upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      return new Response(await request.text(), { status: 404 });
    },
  });
  const project =
    await fixture(`export default {app:{scope:'test',name:'backend-routing'},federation:false,
    dev:{host:'127.0.0.1',port:32146},server:{host:'127.0.0.1',port:32146,modules:['./backend-module.ts']},
    backends:[{from:'/api',to:'http://demo-api:8080/v1'}]};`);
  try {
    await writeFile(
      join(project.root, "backend-module.ts"),
      `
      import {installBackendTargetResolver} from ${JSON.stringify(proxyModule)};
      export default {
        setup(app){installBackendTargetResolver(app,target=>{
          if(target!=='http://demo-api:8080/v1/create?q=1') throw new Error('unexpected target');
          return ${JSON.stringify(upstream.url.href)};
        });},
        routes(app){return app.get('/api/local',()=> 'local');}
      };
    `,
    );
    const built = await start(project.root, ["build"]).result();
    expect(built.code, built.err).toBe(0);
    for (const command of ["dev", "preview"]) {
      const process = start(project.root, [command]);
      try {
        await ready(32146, process, "/api/local");
        const response = await fetch("http://127.0.0.1:32146/api/create?q=1", {
          method: "POST",
          body: "once",
        });
        expect(response.status).toBe(404);
        expect(await response.text()).toBe("once");
      } finally {
        await stop(process);
      }
    }
  } finally {
    await project.close();
    await upstream.stop(true);
  }
}, 30000);
