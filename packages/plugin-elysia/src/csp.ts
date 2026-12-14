import type { CspHeader } from "@micro-chef/server";

export function appendCsp(headers: Headers, { name, value }: CspHeader): void {
  const existing = headers.get(name);
  if (!existing?.split(",").some((policy) => policy.trim() === value)) {
    // Multiple policies are enforced together; retain route/upstream restrictions.
    headers.append(name, value);
  }
}
