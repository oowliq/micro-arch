import { expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { fixture, ready, start, stop } from "./support";

test("build, preview and relocated standalone share caching, compression, MIME and range behavior", async () => {
  const port = 32044;
  const project = await fixture(
    `export default {
    app: { scope: 'demo', name: 'http' }, federation: false,
    basePath: '/front', security: { csp: true },
    server: { host: '127.0.0.1', port: ${port} }
  };`,
    `import './style.css'; import logo from './logo.png';
    document.body.dataset.logo = logo;
    document.body.textContent = ${JSON.stringify("production resource ".repeat(200))};`,
  );
  const relocated = await mkdtemp(join(tmpdir(), "chef http standalone "));
  const origin = `http://127.0.0.1:${port}/front`;
  try {
    await mkdir(join(project.root, "public"));
    await writeFile(
      join(project.root, "public", "settings.json"),
      '{"version":1}',
    );
    await writeFile(
      join(project.root, "public", "manual.deadbeef.js"),
      "public file",
    );
    await writeFile(
      join(project.root, "src", "style.css"),
      '@font-face{font-family:demo;src:url("./font.woff2")}body{color:green}',
    );
    await writeFile(
      join(project.root, "src", "font.woff2"),
      new Uint8Array(20_000).fill(42),
    );
    await writeFile(
      join(project.root, "src", "logo.png"),
      new Uint8Array(20_000).fill(43),
    );
    const packageFile = join(project.root, "package.json");
    await writeFile(packageFile, '{"version":"1.0.0"}');
    const build = await start(project.root, ["build"]).result();
    expect(build.code, build.err).toBe(0);
    await writeFile(packageFile, '{"version":"2.0.0"}');
    const output = join(project.root, "dist");
    const assets = (await readdir(output, { recursive: true })).filter(
      (name) =>
        name.startsWith("static/") && /\.(?:js|css|png|woff2)$/.test(name),
    );
    expect(assets.length).toBeGreaterThanOrEqual(4);
    await cp(output, relocated, { recursive: true });
    for (const mode of ["preview", "standalone"]) {
      const process =
        mode === "preview"
          ? start(project.root, ["preview"])
          : (() => {
              const p = Bun.spawn(
                [
                  globalThis.process.execPath,
                  "--no-env-file",
                  join(relocated, "server/index.js"),
                ],
                {
                  cwd: relocated,
                  stdout: "pipe",
                  stderr: "pipe",
                },
              );
              const out = new Response(p.stdout).text();
              const err = new Response(p.stderr).text();
              return {
                p,
                async result() {
                  return {
                    code: await p.exited,
                    out: await out,
                    err: await err,
                  };
                },
              };
            })();
      try {
        await ready(port, process, "/front/");
        const metadata = await fetch(`${origin}/__chef/meta.json`);
        expect(metadata.headers.get("content-type")).toContain(
          "application/json",
        );
        expect(metadata.headers.get("cache-control")).toBe("no-cache");
        expect(await metadata.json()).toEqual({
          name: "@demo/http",
          version: "1.0.0",
          commitHash: null,
          gitTag: null,
          mode: "production",
          target: "standalone",
        });
        const html = await fetch(`${origin}/`, {
          headers: { "accept-encoding": "identity" },
        });
        expect(html.headers.get("cache-control")).toBe("no-cache");
        expect(html.headers.get("content-security-policy")).toBeTruthy();
        const conditional = await fetch(`${origin}/`, {
          headers: {
            "accept-encoding": "identity",
            "if-none-match": html.headers.get("etag") ?? "",
          },
        });
        expect(conditional.status).toBe(304);
        expect(conditional.headers.get("content-security-policy")).toBeTruthy();
        expect(await conditional.text()).toBe("");
        for (const name of assets) {
          const response = await fetch(`${origin}/${name}`, {
            headers: { "accept-encoding": "identity" },
          });
          expect(response.status).toBe(200);
          expect(response.headers.get("cache-control"), name).toBe(
            "public, max-age=31536000, immutable",
          );
          expect(response.headers.get("x-content-type-options")).toBe(
            "nosniff",
          );
          const bytes = new Uint8Array(await response.arrayBuffer());
          const head = await fetch(`${origin}/${name}`, {
            method: "HEAD",
            headers: { "accept-encoding": "identity" },
          });
          expect(head.headers.get("content-length")).toBe(
            String(bytes.byteLength),
          );
          expect(await head.text()).toBe("");
          const range = await fetch(`${origin}/${name}`, {
            headers: { range: "bytes=1-3", "accept-encoding": "identity" },
          });
          expect(range.status).toBe(206);
          expect(new Uint8Array(await range.arrayBuffer())).toEqual(
            bytes.slice(1, 4),
          );
          if (name.endsWith(".png") || name.endsWith(".woff2")) {
            expect(response.headers.get("content-type")).toBe(
              name.endsWith(".png") ? "image/png" : "font/woff2",
            );
            const compressed = await fetch(`${origin}/${name}`, {
              headers: { "accept-encoding": "br, gzip" },
              decompress: false,
            });
            expect(compressed.headers.get("content-encoding")).toBeNull();
            await compressed.arrayBuffer();
          }
          if (name.endsWith(".js") && bytes.byteLength > 1024) {
            for (const encoding of ["br", "gzip"]) {
              const compressed = await fetch(`${origin}/${name}`, {
                headers: { "accept-encoding": encoding },
                decompress: false,
              });
              expect(compressed.headers.get("content-encoding")).toBe(encoding);
              const encoded = new Uint8Array(await compressed.arrayBuffer());
              expect(encoded.byteLength).toBeLessThan(bytes.byteLength);
              expect(
                new Uint8Array(
                  encoding === "br"
                    ? brotliDecompressSync(encoded)
                    : gunzipSync(encoded),
                ),
              ).toEqual(bytes);
            }
          }
        }
        for (const name of ["settings.json", "manual.deadbeef.js"]) {
          const response = await fetch(`${origin}/${name}`);
          expect(response.headers.get("cache-control")).not.toContain(
            "immutable",
          );
          await response.arrayBuffer();
        }
        for (const name of ["missing.png", "server/index.js"]) {
          const response = await fetch(`${origin}/${name}`);
          expect(response.status).toBe(404);
          expect(response.headers.get("cache-control")).toBe("no-store");
        }
      } finally {
        await stop(process);
      }
      if (mode === "preview") {
        await project.close();
      }
    }
  } finally {
    await project.close();
    await rm(relocated, { recursive: true, force: true });
  }
}, 45_000);
