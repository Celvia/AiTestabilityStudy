export interface StreamGenerationState {
  id: string;
  created: number;
  prevMessageLength: number;
  prevLogprobLength: number;
}

export interface StreamContinuationOptions {
  emitCurrent?: boolean;
  skipEmptyDelta?: boolean;
  completionTokenOffset?: number;
  beforeFinalChunk?: () => Promise<void>;
}

export function onceAsync(action: () => Promise<void>): () => Promise<void> {
  let promise: Promise<void> | undefined;
  return () => {
    promise ??= action();
    return promise;
  };
}

/** Ensure return() releases resources even before an async generator starts. */
export function managedAsyncIterable<T>(
  source: AsyncGenerator<T, void, void>,
  cleanup: () => Promise<void>,
): AsyncIterable<T> {
  let closed = false;
  const close = onceAsync(async () => {
    closed = true;
    await cleanup();
  });
  const iterator: AsyncIterableIterator<T> = {
    async next(): Promise<IteratorResult<T, void>> {
      if (closed) {
        return { done: true, value: undefined };
      }
      try {
        const result = await source.next();
        if (result.done) {
          await close();
        }
        return result;
      } catch (err) {
        await close();
        throw err;
      }
    },
    async return(): Promise<IteratorResult<T, void>> {
      try {
        await source.return(undefined);
      } finally {
        await close();
      }
      return { done: true, value: undefined };
    },
    async throw(err?: unknown): Promise<IteratorResult<T, void>> {
      try {
        if (source.throw !== undefined) {
          return await source.throw(err);
        }
        throw err;
      } finally {
        await close();
      }
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
  return iterator;
}

/** Defer constructing a resource-owning stream until its first operation. */
export function lazyAsyncIterable<T>(
  factory: () => Promise<AsyncIterable<T>>,
): AsyncIterable<T> {
  let iterator: Promise<AsyncIterator<T>> | undefined;
  let finished = false;
  const getIterator = (): Promise<AsyncIterator<T>> => {
    iterator ??= factory().then((iterable) => iterable[Symbol.asyncIterator]());
    return iterator;
  };
  const lazy: AsyncIterableIterator<T> = {
    async next(): Promise<IteratorResult<T, void>> {
      if (finished) {
        return { done: true, value: undefined };
      }
      try {
        const result = await (await getIterator()).next();
        if (result.done) {
          finished = true;
        }
        return result as IteratorResult<T, void>;
      } catch (err) {
        finished = true;
        throw err;
      }
    },
    async return(value?: unknown): Promise<IteratorResult<T, void>> {
      if (iterator === undefined) {
        // Never started: nothing was constructed, so nothing to release.
        finished = true;
        return { done: true, value: undefined };
      }
      finished = true;
      const it = await iterator;
      if (it.return !== undefined) {
        await it.return(value);
      }
      return { done: true, value: undefined };
    },
    async throw(err?: unknown): Promise<IteratorResult<T, void>> {
      if (iterator === undefined) {
        finished = true;
        throw err;
      }
      finished = true;
      const it = await iterator;
      if (it.throw !== undefined) {
        return (await it.throw(err)) as IteratorResult<T, void>;
      }
      if (it.return !== undefined) {
        await it.return(undefined);
      }
      throw err;
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
  return lazy;
}

export function isAsyncIterable<T>(value: unknown): value is AsyncIterable<T> {
  return (
    typeof value === "object" && value !== null && Symbol.asyncIterator in value
  );
}
