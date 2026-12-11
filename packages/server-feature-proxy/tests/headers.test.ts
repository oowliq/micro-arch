import { expect, test } from "bun:test";
import { downstreamResponse } from "../src/headers";

const target = "https://apps.example.com/demo-a";
const mount = "/feature-42/demo-shell/__chef/feature-proxy/L2RlbW8tYQ";

test("Set-Cookie keeps multiple headers, expiry commas and all security attributes", () => {
  const cookies = [
    "root=one; Path=/; Domain=apps.example.com; HttpOnly; Secure; SameSite=None; Partitioned",
    "child=two; Path=/demo-a/api; Expires=Wed, 21 Oct 2037 07:28:00 GMT; Priority=High; HttpOnly",
    "child=; Path=/demo-a; Max-Age=0; Secure; SameSite=Strict",
    "implicit=one; HttpOnly",
    "__Host-session=one; Path=/; Secure; HttpOnly",
  ];
  const headers = new Headers();
  for (const cookie of cookies) {
    headers.append("set-cookie", cookie);
  }
  const response = downstreamResponse(
    new Response(null, { headers }),
    target,
    mount,
  );
  expect(response.headers.getSetCookie()).toEqual([
    cookies[0],
    `child=two; Path=${mount}/api; Expires=Wed, 21 Oct 2037 07:28:00 GMT; Priority=High; HttpOnly`,
    `child=; Path=${mount}; Max-Age=0; Secure; SameSite=Strict`,
    cookies[3],
    cookies[4],
  ]);
});

test("authentication redirects within the remote stay behind the proxy", () => {
  for (const [location, expected] of [
    ["/demo-a/login?next=1", `https://apps.example.com${mount}/login?next=1`],
    ["https://login.example.com/start", "https://login.example.com/start"],
    ["/login", "/login"],
    ["login", "login"],
  ]) {
    const response = downstreamResponse(
      new Response(null, { status: 302, headers: { location } }),
      target,
      mount,
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(expected);
  }
});

test("source-bound routes retain cookie scope for login and resources including deletion", () => {
  const resources = `${mount}/__chef_source/feature`;
  for (const suffix of [
    "value; HttpOnly; SameSite=Lax",
    "; Max-Age=0; HttpOnly",
  ]) {
    const headers = new Headers();
    headers.append("set-cookie", `session=${suffix}; Path=/demo-a`);
    headers.append("set-cookie", `api=${suffix}; Path=/demo-a/api`);
    const response = downstreamResponse(
      new Response(null, { headers }),
      target,
      resources,
      mount,
    );
    expect(response.headers.getSetCookie()).toEqual([
      `session=${suffix}; Path=${mount}`,
      `api=${suffix}; Path=${mount}/api`,
      `api=${suffix}; Path=${resources}/api`,
    ]);
  }
});
