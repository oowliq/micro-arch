import type { ServerModule } from "./types";

export type { ServerModule, ServerContext } from "./types";
export type { ServerOptionsData, ServerValue } from "@micro-chef/server";

/** Runtime entrypoint: deliberately independent of CLI and compiler modules. */
export function defineServer(configuration: ServerModule): ServerModule {
  return configuration;
}
