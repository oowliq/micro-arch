import type { AnyElysia } from "elysia";
import type { CspHeader } from "@micro-chef/server";
import { updateResponseHeaders, wrapResponse } from "./response";

export function applyCsp(app: AnyElysia, policy: CspHeader): void {
  wrapResponse(app, "security.csp", (_request, response) => {
    return updateResponseHeaders(response, (headers) =>
      appendCsp(headers, policy),
    );
  });
}

export function appendCsp(headers: Headers, { name, value }: CspHeader): void {
  const existing = headers.get(name);
  if (!existing?.split(",").some((policy) => policy.trim() === value)) {
    // Multiple policies are enforced together; retain route/upstream restrictions.
    headers.append(name, value);
  }
}
