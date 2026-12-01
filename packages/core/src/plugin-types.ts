import type { CommandDefinition, OptionDefinitions } from "./commands";
import type {
  ExtensionPoint,
  Contributor,
  ExtensionExecutor,
} from "./extensions";
import type { Hook, HookName } from "./hooks";

export interface PluginAPI {
  commands: {
    register<const D extends OptionDefinitions, T = unknown>(
      command: CommandDefinition<D, T>,
    ): void;
  };
  extensions: ExtensionExecutor & {
    contribute<T, C>(
      point: ExtensionPoint<T, C>,
      contributor: Contributor<T, C>,
    ): void;
  };
  hooks: { register(name: HookName, hook: Hook): void };
}

export interface ChefPlugin {
  id: string;
  apiVersion: 1;
  requires?: readonly string[];
  before?: readonly string[];
  after?: readonly string[];
  setup(api: PluginAPI): void;
}

export const definePlugin = (plugin: ChefPlugin): ChefPlugin => plugin;
