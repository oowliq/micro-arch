import {
  ChefError,
  extensionPoint,
  type ExtensionExecutor,
} from "@micro-chef/core";
import type { ServerProvider } from "./types";

export const serverProviderPoint = extensionPoint<
  readonly ServerProvider[],
  void
>("chef:server:provider");

export async function resolveServerProvider(
  extensions: ExtensionExecutor,
): Promise<ServerProvider> {
  const providers = await extensions.apply(serverProviderPoint, [], undefined);

  if (providers.length === 0) {
    throw new ChefError(
      "Серверный провайдер не зарегистрирован. Подключите серверный Chef-плагин.",
    );
  }

  if (providers.length !== 1) {
    throw new ChefError(
      `Зарегистрировано несколько серверных провайдеров: ${providers.map((provider) => provider.id).join(", ")}`,
    );
  }

  return providers[0];
}
