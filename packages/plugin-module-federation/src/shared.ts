import { ChefError } from "@micro-chef/core";

export function assertRuntimeNotShared(shared: unknown): void {
  const check = (name: unknown) => {
    if (
      typeof name === "string" &&
      (name === "@micro-chef/runtime" ||
        name.startsWith("@micro-chef/runtime/"))
    ) {
      throw new ChefError(
        "@micro-chef/runtime нельзя включать в federation.shared: каждому приложению нужен собственный контекст адреса",
      );
    }
  };

  for (const entry of Array.isArray(shared) ? shared : [shared]) {
    if (typeof entry === "string") {
      check(entry);
    } else if (entry && typeof entry === "object") {
      for (const [name, options] of Object.entries(entry)) {
        check(name);
        if (typeof options === "string") {
          check(options);
        } else if (options && typeof options === "object") {
          for (const field of [
            "import",
            "shareKey",
            "packageName",
            "request",
          ]) {
            check(Reflect.get(options, field));
          }
        }
      }
    }
  }
}
