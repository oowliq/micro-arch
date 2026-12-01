export type DisposeCallback = () => void | Promise<void>;

/** Owns command resources and guarantees one LIFO cleanup, including partial failures. */
export function createResourceStack() {
  const callbacks: DisposeCallback[] = [];
  let disposal: Promise<void> | undefined;
  let closed = false;

  async function releaseResources(): Promise<void> {
    const errors: unknown[] = [];

    for (const callback of callbacks.reverse()) {
      try {
        await callback();
      } catch (error) {
        errors.push(error);
      }
    }

    if (errors.length > 0) {
      throw new AggregateError(errors, "Не удалось освободить ресурсы");
    }
  }

  return {
    add(callback: DisposeCallback): void {
      if (closed) {
        throw new Error("Сессия уже завершена");
      }

      callbacks.push(callback);
    },

    dispose(): Promise<void> {
      if (!disposal) {
        closed = true;
        disposal = releaseResources();
      }

      return disposal;
    },
  };
}
