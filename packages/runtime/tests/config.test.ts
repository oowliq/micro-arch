import { expect, test } from "bun:test";
import { loadRuntimeConfig } from "../src/index";

test("runtime loader deduplicates requests, freezes values and isolates URLs without a document", async () => {
  const requests: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      requests.push(request.url);
      await Bun.sleep(10);
      return Response.json({ label: new URL(request.url).pathname, empty: "" });
    },
  });
  try {
    const url = new URL("/one.json", server.url);
    const [first, second] = await Promise.all([
      loadRuntimeConfig(url),
      loadRuntimeConfig(url.href),
    ]);
    expect(first).toBe(second);
    expect(Object.isFrozen(first)).toBe(true);
    expect(first).toEqual({ label: "/one.json", empty: "" });
    expect(await loadRuntimeConfig(url)).toBe(first);
    expect(requests.length).toBe(1);
    expect(await loadRuntimeConfig(new URL("/two.json", server.url))).toEqual({
      label: "/two.json",
      empty: "",
    });
  } finally {
    server.stop(true);
  }
});

test("runtime loader rejects bad HTTP and JSON without leaking bodies and retries failures", async () => {
  let response = new Response("private-sentinel", { status: 503 });
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch() {
      return response.clone();
    },
  });
  try {
    for (const invalid of [
      response,
      new Response("private-sentinel"),
      Response.json([]),
      Response.json({ secret: 42 }),
      Response.json(JSON.parse('{"__proto__":"bad"}')),
    ]) {
      response = invalid;
      try {
        await loadRuntimeConfig(server.url);
        throw new Error("Expected invalid config");
      } catch (error) {
        expect(String(error)).toContain("runtime-конфигурац");
        expect(String(error)).not.toContain("private-sentinel");
      }
    }
    response = Response.json({ label: "recovered" });
    expect(await loadRuntimeConfig(server.url)).toEqual({
      label: "recovered",
    });
    await expect(
      loadRuntimeConfig("file:///private/config.json"),
    ).rejects.toThrow();
    await expect(loadRuntimeConfig()).rejects.toThrow("URL");
  } finally {
    server.stop(true);
  }
});

test("runtime loader errors do not disclose malformed URLs", async () => {
  for (const address of [
    "http://private-sentinel:bad-port/",
    "https://user:private-sentinel@example.com/config",
    "private-sentinel",
  ]) {
    try {
      await loadRuntimeConfig(address);
      throw new Error("Expected invalid URL");
    } catch (error) {
      expect(String(error)).toContain("runtime-конфигурац");
      expect(String(error)).not.toContain("private-sentinel");
    }
  }
});
