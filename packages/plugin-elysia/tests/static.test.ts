import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAssetHandler } from "../src/static";
import { prepareStaticAssets } from "../src/static-assets";
import { brotliDecompressSync, gunzipSync } from "node:zlib";

const files = [
  "index.html",
  "mf-manifest.json",
  "app.js",
  "app.a1b2c3d4.js",
  "logo.a1b2c3d4.png",
  "font.woff2",
];

test("static Vary preserves wildcard and does not duplicate configured field names", async () => {
  for (const [vary, expected] of [
    ["*", "*"],
    ["accept-encoding, origin", "accept-encoding, origin"],
  ]) {
    const fixture = await staticFixture({ Vary: vary });
    try {
      const response = await fixture.handle(
        new Request("http://localhost/app/app.js"),
      );
      expect(response.headers.get("vary")).toBe(expected);
    } finally {
      await fixture.close();
    }
  }
});

async function staticFixture(
  headers: Record<string, string>,
  content = "content",
  deploymentPrefix = "",
) {
  const directory = await mkdtemp(join(tmpdir(), "chef static headers "));
  await Promise.all(
    files.map((name) => writeFile(join(directory, name), content)),
  );
  const handle = await createAssetHandler(
    directory,
    {
      base: "/app",
      host: "127.0.0.1",
      port: 3000,
      mode: "production",
      origins: ["https://host.example.com"],
      headers,
      immutableAssets: ["app.a1b2c3d4.js"],
      silent: true,
      files,
      assets: await prepareStaticAssets(directory, files),
    },
    deploymentPrefix,
  );

  return {
    handle,
    close: () => rm(directory, { recursive: true, force: true }),
  };
}

test("deployment HTML is compressed after rewriting and keeps HEAD metadata without validators", async () => {
  const html =
    '<meta name="chef-deployment-prefix" content=""><script data-chef-asset src="/app/app.js"></script>' +
    "<p>content</p>".repeat(200);
  const fixture = await staticFixture(
    { "Cache-Control": "public,max-age=31536000,immutable" },
    html,
    "/feature",
  );
  try {
    const request = (method: string) =>
      fixture.handle(
        new Request("http://localhost/app/", {
          method,
          headers: { "accept-encoding": "br", "if-none-match": "*" },
        }),
      );
    const response = await request("GET");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("etag")).toBeNull();
    expect(response.headers.get("last-modified")).toBeNull();
    expect(response.headers.get("content-encoding")).toBe("br");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(brotliDecompressSync(bytes).toString()).toContain(
      'src="/feature/app/app.js"',
    );
    const head = await request("HEAD");
    expect(head.headers.get("content-length")).toBe(String(bytes.byteLength));
    expect(head.headers.get("content-encoding")).toBe("br");
    expect(await head.text()).toBe("");
  } finally {
    await fixture.close();
  }
});

test("only compiler-confirmed hashed assets are immutable; public lookalikes revalidate", async () => {
  const fixture = await staticFixture({});
  try {
    const compiled = await fixture.handle(
      new Request("http://localhost/app/app.a1b2c3d4.js"),
    );
    expect(compiled.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    for (const [name, type] of [
      ["logo.a1b2c3d4.png", "image/png"],
      ["font.woff2", "font/woff2"],
    ]) {
      const response = await fixture.handle(
        new Request(`http://localhost/app/${name}`),
      );
      expect(response.headers.get("cache-control")).not.toContain("immutable");
      expect(response.headers.get("content-type")).toBe(type);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    }
  } finally {
    await fixture.close();
  }
});

test("GET and HEAD revalidate with ETag lists, weak tags and dates, retaining CORS", async () => {
  const fixture = await staticFixture({});
  try {
    const request = (headers: Record<string, string>, method = "GET") =>
      fixture.handle(
        new Request("http://localhost/app/app.js", { method, headers }),
      );
    const first = await request({});
    const etag = first.headers.get("etag");
    const modified = first.headers.get("last-modified");
    expect(etag).toMatch(/^"[a-f0-9]+"$/);
    expect(modified).toBeTruthy();
    const cors = await request({
      origin: "https://host.example.com",
      "if-none-match": etag ?? "",
    });
    expect(cors.status).toBe(304);
    expect(cors.headers.get("access-control-allow-origin")).toBe(
      "https://host.example.com",
    );
    expect(cors.headers.get("vary")).toContain("Origin");
    expect(first.headers.get("vary")).toContain("Origin");
    const conditions: Record<string, string>[] = [
      { "if-none-match": `"other", W/${etag}` },
      { "if-none-match": "*" },
      { "if-modified-since": modified ?? "" },
    ];
    for (const method of ["GET", "HEAD"]) {
      for (const headers of conditions) {
        const response = await request(headers, method);
        expect(response.status).toBe(304);
        expect(response.headers.get("etag")).toBe(etag);
        expect(await response.text()).toBe("");
      }
      const changed = await request(
        { "if-none-match": '"different"', "if-modified-since": modified ?? "" },
        method,
      );
      expect(changed.status).toBe(200);
      expect(changed.headers.get("content-length")).toBe("7");
      if (method === "HEAD") {
        expect(await changed.text()).toBe("");
      }
    }
  } finally {
    await fixture.close();
  }
});

test("precompressed assets negotiate qualities, vary caches and validate representation-specific ETags", async () => {
  const content = "export const greeting = 'hello world';\n".repeat(100);
  const fixture = await staticFixture({ Vary: "X-Theme" }, content);
  try {
    const request = (
      accept: string,
      method = "GET",
      extra: Record<string, string> = {},
    ) =>
      fixture.handle(
        new Request("http://localhost/app/app.js", {
          method,
          headers: { "accept-encoding": accept, ...extra },
        }),
      );
    const identity = await request("identity");
    for (const [accept, expected] of [
      ["gzip, br", "br"],
      ["br;q=0, gzip;q=0.8", "gzip"],
      ["br;q=0.5, gzip;q=1", "gzip"],
      ["*;q=1", "br"],
    ]) {
      const response = await request(accept);
      expect(response.headers.get("content-encoding")).toBe(expected);
      expect(response.headers.get("vary")).toBe(
        "X-Theme, Origin, Accept-Encoding",
      );
      expect(response.headers.get("etag")).not.toBe(
        identity.headers.get("etag"),
      );
      const bytes = new Uint8Array(await response.arrayBuffer());
      const decoded =
        expected === "br" ? brotliDecompressSync(bytes) : gunzipSync(bytes);
      expect(decoded.toString()).toBe(content);
      const head = await request(accept, "HEAD");
      expect(head.headers.get("content-length")).toBe(String(bytes.byteLength));
      expect(await head.text()).toBe("");
      const conditional = await request(accept, "GET", {
        "if-none-match": response.headers.get("etag") ?? "",
      });
      expect(conditional.status).toBe(304);
      expect(await conditional.text()).toBe("");
      expect(
        (
          await request("identity", "GET", {
            "if-none-match": response.headers.get("etag") ?? "",
          })
        ).status,
      ).toBe(200);
    }
    expect(
      (await request("br;q=0,gzip;q=0")).headers.get("content-encoding"),
    ).toBeNull();
    expect((await request("br;q=0,gzip;q=0,identity;q=0")).status).toBe(406);
    for (const file of ["logo.a1b2c3d4.png", "font.woff2"]) {
      const response = await fixture.handle(
        new Request(`http://localhost/app/${file}`, {
          headers: { "accept-encoding": "br, gzip" },
        }),
      );
      expect(response.headers.get("content-encoding")).toBeNull();
      expect(await response.text()).toBe(content);
    }
    const hidden = await fixture.handle(
      new Request("http://localhost/app/server/assets/private.br"),
    );
    expect(hidden.status).toBe(404);
  } finally {
    await fixture.close();
  }
});

test("static byte ranges support bounded, open, suffix and If-Range requests", async () => {
  const fixture = await staticFixture({});
  try {
    const request = (headers: Record<string, string>, method = "GET") =>
      fixture.handle(
        new Request("http://localhost/app/app.js", { method, headers }),
      );
    for (const [range, content, position] of [
      ["bytes=1-3", "ont", "1-3"],
      ["bytes=4-", "ent", "4-6"],
      ["bytes=-2", "nt", "5-6"],
    ]) {
      const response = await request({ range });
      expect(response.status).toBe(206);
      expect(response.headers.get("content-range")).toBe(`bytes ${position}/7`);
      expect(await response.text()).toBe(content);
    }
    const invalid = await request({ range: "bytes=7-" });
    expect(invalid.status).toBe(416);
    expect(invalid.headers.get("content-range")).toBe("bytes */7");
    const first = await request({});
    expect(
      (
        await request({
          range: "bytes=0-1",
          "if-range": first.headers.get("etag") ?? "",
        })
      ).status,
    ).toBe(206);
    expect(
      (await request({ range: "bytes=0-1", "if-range": '"old"' })).status,
    ).toBe(200);
    expect((await request({ range: "bytes=0-1" }, "HEAD")).status).toBe(200);
    expect((await request({ range: "bytes=0-1,4-5" })).status).toBe(200);
  } finally {
    await fixture.close();
  }
});

test("missing assets are not cached or replaced by the SPA", async () => {
  const fixture = await staticFixture({});
  try {
    const response = await fixture.handle(
      new Request("http://localhost/app/missing.js", {
        headers: { accept: "text/html" },
      }),
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  } finally {
    await fixture.close();
  }
});

test("static responses preserve explicit Cache-Control regardless of casing", async () => {
  for (const header of ["Cache-Control", "cache-control", "cAcHe-CoNtRoL"]) {
    const fixture = await staticFixture({ [header]: "no-store" });
    try {
      for (const method of ["GET", "HEAD"]) {
        for (const path of [
          "/app/",
          "/app/nested/route",
          "/app/mf-manifest.json",
          "/app/app.js",
        ]) {
          const response = await fixture.handle(
            new Request(`http://localhost${path}`, {
              method,
              headers: { accept: "text/html" },
            }),
          );
          expect(response.status).toBe(200);
          expect(response.headers.get("cache-control")).toBe("no-store");
        }
      }
    } finally {
      await fixture.close();
    }
  }
});

test("static responses retain default cache policies when none is configured", async () => {
  const fixture = await staticFixture({});
  try {
    for (const [file, policy] of [
      ["index.html", "no-cache"],
      ["mf-manifest.json", "no-cache"],
      ["app.js", "public, max-age=0, must-revalidate"],
    ]) {
      const response = await fixture.handle(
        new Request(`http://localhost/app/${file}`),
      );
      expect(response.headers.get("cache-control")).toBe(policy);
    }
  } finally {
    await fixture.close();
  }
});
