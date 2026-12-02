import type { ServerConfig } from "./types";

export type { ServerConfig, ServerContext } from "./types";
export type { ServerOptionsData, ServerValue } from "@micro-chef/server";

/** Runtime entrypoint: deliberately independent of CLI and compiler modules. */
export function defineServerConfig(configuration: ServerConfig): ServerConfig {
  return configuration;
}
