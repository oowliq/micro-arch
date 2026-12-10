import { expect, test } from "bun:test";
import { createAuthRoutes } from "../src/auth-routes";
import { upstreamHeaders } from "../src/headers";

const route = {
  origin: "https://apps.example.com",
  mount: "/__chef/feature-proxy/L2RlbW8tYQ",
  publicMount: "/feature/entry/__chef/feature-proxy/L2RlbW8tYQ",
  target: "https://apps.example.com/demo-a",
};

test("auth routing survives a replica change without forwarding the routing cookie", () => {
  const firstReplica = createAuthRoutes("/feature", "/entry");
  const secondReplica = createAuthRoutes("/feature", "/entry");
  const setCookie = firstReplica.remember(route);
  const cookie = setCookie.split(";", 1)[0];
  const login = new Request(`${route.origin}${route.mount}/login`, {
    headers: {
      cookie: `session=one; ${cookie}; csrf=two`,
      authorization: "Bearer example",
    },
  });
  expect(setCookie).toContain("SameSite=None");
  expect(setCookie).toContain("Secure");
  expect(secondReplica.resolve(login, route.origin)).toMatchObject({
    target: route.target,
  });
  expect(
    secondReplica.resolve(login, "https://other.example.com"),
  ).toBeUndefined();
  expect(
    secondReplica.resolve(
      new Request(`${route.origin}/other/login`, { headers: { cookie } }),
      route.origin,
    ),
  ).toBeUndefined();
  const headers = upstreamHeaders(login, "x-chef-feature-gateway");
  expect(headers.get("cookie")).toBe("session=one; csrf=two");
  expect(headers.get("authorization")).toBe("Bearer example");
  expect(secondReplica.forget(login, route.origin)).toContain("Max-Age=0");
});

test("untrusted routing hints cannot select arbitrary URLs, paths or deployments", () => {
  const routes = createAuthRoutes("/feature", "/entry");
  const expires = Date.now() + 60_000;
  for (const hint of [
    [route.origin, "/other-feature", route.mount, "default", expires],
    [
      route.origin,
      "/feature",
      route.mount,
      "https://other.example.com",
      expires,
    ],
    [route.origin, "/feature", route.mount, "default", 0],
    [
      route.origin,
      "/feature",
      "/__chef/feature-proxy/Ly9ldmlsLmV4YW1wbGU",
      "default",
      expires,
    ],
    [route.origin, "/feature", "/__chef/internal", "default", expires],
  ]) {
    const cookie = `__chef_feature_route=${Buffer.from(JSON.stringify(hint)).toString("base64url")}`;
    const request = new Request(`${route.origin}${hint[2]}/login`, {
      headers: { cookie },
    });
    expect(routes.resolve(request, route.origin)).toBeUndefined();
  }
  const featureRoute = { ...route, target: `${route.origin}/feature/demo-a` };
  const cookie = routes.remember(featureRoute).split(";", 1)[0];
  const request = new Request(`${route.origin}${route.mount}/login`, {
    headers: { cookie },
  });
  expect(routes.resolve(request, route.origin)?.target).toBe(
    featureRoute.target,
  );
});

test("a parent routing hint cannot change a nested gateway source", () => {
  const routes = createAuthRoutes("/feature", "/entry");
  const parent = {
    origin: route.origin,
    mount: "/feature/entry",
    publicMount: "/feature/entry",
    target: `${route.origin}/entry`,
  };
  const cookie = routes.remember(parent).split(";", 1)[0];
  const request = new Request(`${route.origin}${route.publicMount}/login`, {
    headers: { cookie },
  });
  expect(routes.resolve(request, route.origin)).toBeUndefined();
});
