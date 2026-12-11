import { createSocket } from "node:dgram";
import { Resolver } from "node:dns/promises";
import { expect, test } from "bun:test";
import { createFeatureBackends } from "../src/backends";

// A real UDP DNS server: echo the question and emit an A record or DNS error.
async function dnsFixture() {
  const server = createSocket("udp4");
  let responseCode = 3;
  let ignore = false;
  let queried = Promise.withResolvers<void>();
  server.on("message", (question, peer) => {
    queried.resolve();
    if (ignore) {
      return;
    }
    const type = question.readUInt16BE(question.length - 4);
    const hasAddress = responseCode === 0 && type === 1;
    const header = Buffer.from(question.subarray(0, 12));
    header.writeUInt16BE(0x8180 | responseCode, 2);
    header.writeUInt16BE(hasAddress ? 1 : 0, 6);
    const answer = hasAddress
      ? Buffer.from([0xc0, 0x0c, 0, 1, 0, 1, 0, 0, 0, 0, 0, 4, 10, 0, 0, 1])
      : Buffer.alloc(0);
    server.send(
      Buffer.concat([header, question.subarray(12), answer]),
      peer.port,
      peer.address,
    );
  });
  await new Promise<void>((resolve) => server.bind(0, "127.0.0.1", resolve));
  const address = server.address();
  const resolver = new Resolver({ timeout: 200, tries: 1 });
  resolver.setServers([`127.0.0.1:${address.port}`]);
  return {
    resolver,
    setCode(code: number) {
      responseCode = code;
    },
    silence() {
      ignore = true;
      queried = Promise.withResolvers<void>();
      return queried.promise;
    },
    close() {
      resolver.cancel();
      server.close();
    },
  };
}

test("real DNS observes a Service appearing after NXDOMAIN without restarting", async () => {
  const dns = await dnsFixture();
  const backend = createFeatureBackends(
    "/feature-42",
    { namespace: "products", domain: "cluster.local" },
    dns.resolver,
  );
  try {
    expect(await backend.resolve("http://demo-api:8080/v1")).toBe(
      "http://demo-api:8080/v1",
    );
    dns.setCode(0);
    expect(await backend.resolve("http://demo-api:8080/v1")).toBe(
      "http://demo-api-feature-42:8080/v1",
    );
    dns.setCode(2);
    await expect(backend.resolve("http://other-api:8080/v1")).rejects.toThrow();
  } finally {
    backend.close();
    dns.close();
  }
});

test("real DNS queries are cancelled on shutdown", async () => {
  const dns = await dnsFixture();
  const backend = createFeatureBackends(
    "/feature-42",
    { namespace: "products", domain: "cluster.local" },
    dns.resolver,
  );
  try {
    const queried = dns.silence();
    const pending = backend.resolve("http://demo-api/");
    const rejected = expect(pending).rejects.toThrow();
    await queried;
    backend.close();
    await rejected;
  } finally {
    backend.close();
    dns.close();
  }
});
