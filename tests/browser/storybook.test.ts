import { expect, test } from "bun:test";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { fixture, ready, start, stop } from "../integration/support";

const plugin = resolve("packages/plugin-storybook");
const origin = "http://127.0.0.1:32816";
const shared = {
  react: { singleton: true, requiredVersion: "^19.3.1" },
  "react-dom": { singleton: true, requiredVersion: "^19.3.1" },
};

async function prepareProject(root: string) {
  await symlink(
    join(plugin, "node_modules"),
    join(root, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      name: "fixture",
      private: true,
      type: "module",
      dependencies: { react: "19.3.1", "react-dom": "19.3.1" },
    }),
  );
}

async function configureStorybook(root: string, extra = "", imports = "") {
  await mkdir(join(root, ".storybook"));
  await writeFile(
    join(root, ".storybook/main.ts"),
    `
      ${imports}
      if (!process.versions.bun) throw new Error("Expected Storybook to run under Bun");
      export default {
        framework:"storybook-react-rsbuild",
        stories:["../src/**/*.stories.tsx"],
        typescript:{reactDocgen:false},
        ${extra}
      };`,
  );
}

const counter = (label: string) => `import {useState} from "react";
export default function Counter() {
  const [count,setCount] = useState(0);
  return <button onClick={()=>setCount(count+1)}>${label} {count}</button>
}`;

test("Storybook through Elysia shares React with a remote, refreshes and proxies authenticated HTTP/WS", async () => {
  const backend = Bun.serve<{ cookie: string }>({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, server) {
      const { pathname } = new URL(request.url);
      const cookie = request.headers.get("cookie") ?? "";
      if (pathname === "/login") {
        return new Response("ok", {
          headers: {
            "set-cookie": "session=chef; HttpOnly; Path=/; SameSite=Lax",
          },
        });
      }
      if (
        pathname === "/socket" &&
        server.upgrade(request, { data: { cookie } })
      ) {
        return;
      }
      return new Response(`${pathname}:${cookie}`);
    },
    websocket: {
      message(socket, message) {
        socket.send(`${message}:${socket.data.cookie}`);
      },
    },
  });
  const remote = await fixture(`export default {
    app:{scope:"demo",name:"widgets"},server:{host:"127.0.0.1",port:32817},
    federation:{shared:${JSON.stringify(shared)},exposes:{"./Badge":"./src/Badge.tsx"}}
  }`);
  const host = await fixture(
    `
    import {createTailwindPlugin} from ${JSON.stringify(resolve("packages/plugin-tailwind/dist/index.js"))};
    import {createStorybookPlugin} from ${JSON.stringify(join(plugin, "dist/index.js"))};
    export default {
      app:{scope:"demo",name:"catalog",entry:"./src/not-an-app.ts"},
      dev:{host:"127.0.0.1"}, basePath:"/demo",
      plugins:[createTailwindPlugin(),createStorybookPlugin({federation:true})],
      federation:{shared:${JSON.stringify(shared)}, remotes:[{name:"@demo/widgets",entry:"http://127.0.0.1:32817/mf-manifest.json"}]},
      backends:[{from:"/api",to:"http://127.0.0.1:${backend.port}"}],
      runtimeConfig:{label:"CHEF_TEST_LABEL"},
      rsbuild:{configure(config){config.resolve={alias:{"@ui":"./src"}};}}
    };`,
    undefined,
    `export default {routes(app,ctx){ app.get("/custom",()=>ctx.mode); }};`,
  );
  const processes: ReturnType<typeof start>[] = [];
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const logs: string[] = [];
  try {
    await prepareProject(host.root);
    await prepareProject(remote.root);
    await writeFile(
      join(remote.root, "src/Badge.tsx"),
      `import {useState} from "react";
    export default function Badge(){ const [text] = useState("remote");return <b>{text}</b> }`,
    );
    await configureStorybook(host.root);
    await writeFile(
      join(host.root, ".env.development"),
      "PUBLIC_TITLE=development\nCHEF_TEST_LABEL=runtime",
    );
    const component = join(host.root, "src/Counter.tsx");
    await writeFile(component, counter("Before"));
    await writeFile(
      join(host.root, "tailwind.config.cjs"),
      "module.exports={content:['./src/**/*.tsx']};",
    );
    await writeFile(
      join(host.root, "src/widget.scss"),
      "$ink: #123456; button {color:$ink; @apply p-4;}",
    );
    await writeFile(
      join(host.root, "src/Widget.stories.tsx"),
      `
      import Counter from "@ui/Counter";
      import Badge from "@demo/widgets/Badge";
      import {getRuntimeConfig} from "@micro-chef/runtime";
      import "./widget.scss";
      export default { title:"Widget" };
      export const Basic = () => <><Counter/><Badge/><span>{import.meta.env.PUBLIC_TITLE}:{getRuntimeConfig().label}</span></>;
    `,
    );
    const built = await start(remote.root, ["build"]).result();
    expect(built.code, built.out + built.err).toBe(0);
    processes.push(start(remote.root, ["preview"]));
    await ready(32817, processes[0]);
    // Keep pnpm exec's package manager hint while hiding all executables on PATH.
    const withoutNode = {
      PATH: host.root,
      npm_config_user_agent: "pnpm/12.25.1",
    };
    processes.push(
      start(host.root, ["storybook", "--port", "32816"], withoutNode),
    );
    await ready(32816, processes[1], "/index.json");
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.on("pageerror", (error) => logs.push(error.message));

    const sockets: string[] = [];
    page.on("websocket", (ws) => {
      sockets.push(ws.url().split("?")[0]);
    });
    const requests: string[] = [];
    page.on("request", (request) => requests.push(request.url()));
    await page.goto(`${origin}/?path=/story/widget--basic`);
    const frame = page.frameLocator("#storybook-preview-iframe");
    const button = frame.getByRole("button", { name: "Before 0" });
    await button.click({ timeout: 12000 });
    expect(await frame.locator("b").textContent()).toBe("remote");
    expect(await frame.getByText("development:runtime").count()).toBe(1);
    expect(
      await frame
        .getByText("Before 1")
        .evaluate((el) => getComputedStyle(el).color),
    ).toBe("rgb(18, 52, 86)");
    expect(
      await frame
        .getByText("Before 1")
        .evaluate((el) => getComputedStyle(el).padding),
    ).toBe("16px");
    expect(
      requests.some(
        (url) =>
          url.startsWith(`${origin}/demo/`) &&
          url.endsWith("/mf-manifest.json"),
      ),
    ).toBe(true);
    const auth = await frame.locator("body").evaluate(async (body) => {
      body.dataset.persistent = "yes";
      await fetch("/api/login", { method: "POST" });
      const profile = await (await fetch("/api/me")).text();
      const custom = await (await fetch("/demo/custom")).text();
      const websocket = await new Promise<string>((resolve, reject) => {
        const socket = new WebSocket("/api/socket");
        socket.onopen = () => socket.send("hi");
        socket.onmessage = (event) => {
          resolve(event.data);
          socket.close();
        };
        socket.onerror = () => reject(new Error("WebSocket"));
      });
      return { profile, custom, websocket, visible: document.cookie };
    });
    expect(auth).toEqual({
      profile: "/me:session=chef",
      custom: "development",
      websocket: "hi:session=chef",
      visible: "",
    });
    expect(sockets).toContain("ws://127.0.0.1:32816/storybook-server-channel");
    expect(sockets).toContain("ws://127.0.0.1:32816/rsbuild-hmr");
    expect(
      sockets.every((url) => url.startsWith("ws://127.0.0.1:32816/")),
      sockets.join(),
    ).toBe(true);
    await writeFile(component, counter("After"));
    await frame.getByText("After 1").waitFor({ timeout: 10000 });
    expect(await frame.locator("body").getAttribute("data-persistent")).toBe(
      "yes",
    );
    expect(
      requests.some(
        (url) => url.startsWith(`${origin}/`) && url.endsWith(".hot-update.js"),
      ),
    ).toBe(true);
    expect(logs).toEqual([]);
    await browser.close();
    browser = undefined;
    const running = processes.pop();
    if (running) {
      const stopped = await stop(running);
      if (process.platform !== "win32") {
        expect(stopped.code).toBe(143);
      }
    }
    const staticBuild = await start(host.root, ["storybook-build"], {
      ...withoutNode,
      CHEF_TEST_LABEL: "static",
    }).result();
    expect(staticBuild.code, staticBuild.out + staticBuild.err).toBe(0);
    expect(
      await Bun.file(join(host.root, "storybook-static/iframe.html")).exists(),
    ).toBe(true);
  } finally {
    await browser?.close();
    for (const child of processes.reverse()) {
      await stop(child);
    }
    await backend.stop(true);
    await host.close();
    await remote.close();
  }
}, 60000);

test("Storybook keeps a custom rsbuildFinal and leaves remotes disabled by default", async () => {
  const project = await fixture(`
    import {createStorybookPlugin} from ${JSON.stringify(join(plugin, "dist/index.js"))};
    export default {
      app:{scope:"demo",name:"local"},
      plugins:[createStorybookPlugin({port:32818})],
      federation:{remotes:["@demo/unconfigured"]},
    };`);
  let service: ReturnType<typeof start> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    await prepareProject(project.root);
    await configureStorybook(
      project.root,
      `
      async rsbuildFinal(config) {
        config.source.define.__CUSTOM_LABEL__ = JSON.stringify("Custom");
        return config;
      }
    `,
    );
    const component = join(project.root, "src/Counter.tsx");
    await writeFile(component, counter("First"));
    await writeFile(
      join(project.root, "src/Local.stories.tsx"),
      `
      import Counter from "./Counter";
      export default {title:"Local"};
      export const Basic = () => <><Counter/><span>{__CUSTOM_LABEL__}</span></>;
    `,
    );
    service = start(project.root, ["storybook"]);
    await ready(32818, service, "/index.json", "localhost");
    const address = "http://localhost:32818";
    expect(
      (
        await fetch(`${address}/index.json`, {
          headers: { origin: "http://untrusted.example" },
        })
      ).status,
    ).toBe(403);
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(`${address}/iframe.html?id=local--basic&viewMode=story`);
    await page.getByText("First 0").click({ timeout: 12000 });
    expect(await page.getByText("Custom", { exact: true }).count()).toBe(1);
    await writeFile(component, counter("Second"));
    await page.getByText("Second 1").waitFor({ timeout: 10000 });
  } finally {
    await browser?.close();
    if (service) {
      await stop(service);
    }
    await project.close();
  }
}, 45000);

test("existing Storybook configs can still apply chefRsbuild explicitly", async () => {
  const project = await fixture(`
    import {createStorybookPlugin} from ${JSON.stringify(join(plugin, "dist/index.js"))};
    export default {
      app:{scope:"demo",name:"explicit-hook"},
      plugins:[createStorybookPlugin({federation:true})],
      federation:{shared:${JSON.stringify(shared)}},
    };`);
  try {
    await prepareProject(project.root);
    await configureStorybook(
      project.root,
      "rsbuildFinal:chefRsbuild,",
      `import { chefRsbuild } from ${JSON.stringify(pathToFileURL(join(plugin, "dist/preview.js")).href)};`,
    );
    await writeFile(
      join(project.root, "src/Local.stories.tsx"),
      'export default {title:"Local"}; export const Basic = () => <button/>;',
    );
    const { code, out, err } = await start(project.root, [
      "storybook-build",
    ]).result();
    expect(code, out + err).toBe(0);
  } finally {
    await project.close();
  }
}, 20000);
