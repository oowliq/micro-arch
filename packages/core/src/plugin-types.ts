import type { CommandDefinition, OptionDefinitions } from "./commands.js";
import type { ExtensionPoint, Contributor } from "./extensions.js";
import type { Hook, HookName } from "./hooks.js";

export interface PluginAPI {
  commands: {
    register<const D extends OptionDefinitions, T = unknown>(
      command: CommandDefinition<D, T>,
    ): void;
  };
  extensions: {
    contribute<T, C>(
      point: ExtensionPoint<T, C>,
      contributor: Contributor<T, C>,
    ): void;
  };
  hooks: { register(name: HookName, hook: Hook): void };
}
export interface ArchPlugin {
  id: string;
  apiVersion: 1;
  requires?: readonly string[];
  before?: readonly string[];
  after?: readonly string[];
  setup(api: PluginAPI): void;
}
export const definePlugin = (plugin: ArchPlugin): ArchPlugin => plugin;
