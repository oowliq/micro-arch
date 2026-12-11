import { expect, test } from "bun:test";
import { createFeatureBackends } from "../src/backends";
import { parseKubernetesDns, featureServiceTarget } from "../src/kubernetes";

const dns = { namespace: "products", domain: "cluster.local" };
const absent = () =>
  Promise.reject(Object.assign(new Error("absent"), { code: "ENOTFOUND" }));

test("Pod search suffix determines namespace and cluster domain", () => {
  expect(
    parseKubernetesDns(
      "nameserver 10.0.0.10\nsearch products.svc.cluster.local svc.cluster.local cluster.local\n",
    ),
  ).toEqual(dns);
  expect(
    parseKubernetesDns(
      "search team.svc.internal.test svc.internal.test # comment",
    ),
  ).toEqual({ namespace: "team", domain: "internal.test" });
  expect(parseKubernetesDns("search example.test\n")).toBeUndefined();
});

test("feature Service suffix preserves namespace, port, path and query", () => {
  for (const host of [
    "demo-api",
    "demo-api.products",
    "demo-api.products.svc",
    "demo-api.products.svc.cluster.local",
  ]) {
    const target = featureServiceTarget(
      `http://${host}:8080/v1/%2F?q=%2f`,
      "feature-42",
      dns,
    );
    expect(target?.hostname).toBe(
      "demo-api-feature-42.products.svc.cluster.local",
    );
    expect(target?.url).toBe(
      `http://${host.replace("demo-api", "demo-api-feature-42")}:8080/v1/%2F?q=%2f`,
    );
  }
  expect(
    featureServiceTarget("http://demo-api.other.svc:8080/", "feature-42", dns)
      ?.hostname,
  ).toBe("demo-api-feature-42.other.svc.cluster.local");
  expect(
    featureServiceTarget(
      "http://demo-api.team.svc.internal.test/",
      "feature-42",
    )?.hostname,
  ).toBe("demo-api-feature-42.team.svc.internal.test");
});

test("external, ambiguous, explicit feature and impossible Service names remain untouched", () => {
  for (const host of [
    "api.example.com",
    "api.other",
    "localhost",
    "127.0.0.1",
    "[::1]",
    "demo-api-feature-42.products",
    "demo-api.team.svc.other.test",
    `${"a".repeat(60)}.products`,
  ]) {
    expect(
      featureServiceTarget(`http://${host}/`, "feature-42", dns),
    ).toBeUndefined();
  }
  expect(
    featureServiceTarget("http://demo-api/", "feature-42"),
  ).toBeUndefined();
});

test("DNS is rechecked after absence, while pending probes are shared", async () => {
  let addresses: string[] = [];
  let queries = 0;
  const backend = createFeatureBackends("/feature-42", dns, {
    async resolve4(host) {
      expect(host).toBe("demo-api-feature-42.products.svc.cluster.local");
      queries++;
      return addresses;
    },
    resolve6: absent,
    cancel() {},
  });
  const original = "http://demo-api:8080/api";
  expect(await backend.resolve(original)).toBe(original);
  addresses = ["10.0.0.1"];
  expect(
    await Promise.all([backend.resolve(original), backend.resolve(original)]),
  ).toEqual([
    "http://demo-api-feature-42:8080/api",
    "http://demo-api-feature-42:8080/api",
  ]);
  expect(queries).toBe(2);
  backend.close();
  await expect(backend.resolve(original)).rejects.toThrow();
});

test("IPv6 alone is sufficient; transient DNS failures never select default", async () => {
  const ipv6 = createFeatureBackends("/feature-42", dns, {
    resolve4: absent,
    async resolve6() {
      return ["::1"];
    },
    cancel() {},
  });
  expect(await ipv6.resolve("http://demo-api/")).toBe(
    "http://demo-api-feature-42/",
  );
  ipv6.close();
  const failure = new Error("DNS SERVFAIL");
  const broken = createFeatureBackends("/feature-42", dns, {
    resolve4: absent,
    async resolve6() {
      throw failure;
    },
    cancel() {},
  });
  await expect(broken.resolve("http://demo-api/")).rejects.toBe(failure);
  broken.close();
});

test("invalid deployment fails explicitly before installing backend routing", () => {
  expect(() => createFeatureBackends("/feature/path", dns)).toThrow("DNS");
});

test("absolute DNS names never use Pod search expansion", () => {
  for (const host of ["api.", "api.products.", "api.products.svc."]) {
    expect(
      featureServiceTarget(`http://${host}/`, "feature-42", dns),
    ).toBeUndefined();
  }
  expect(
    featureServiceTarget(
      "http://api.products.svc.cluster.local./",
      "feature-42",
      dns,
    )?.url,
  ).toBe("http://api-feature-42.products.svc.cluster.local./");
});
