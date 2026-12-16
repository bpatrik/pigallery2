// The hook points of the app (server: `extension.events`, browser: `context.events`), see ExtensionEvent.

/**
 * Runs before the app's step. Gets its arguments as a list (changed by the earlier `before` handlers) and returns them, changed or not.
 * To skip the app's step: set `event.stopPropagation = true` and return its output instead.
 * Then the app's step, the later `before` handlers and every `after` handler are skipped.
 */
export type IExtensionBeforeEventHandler<I extends unknown[], O> = (input: I, event: { stopPropagation: boolean }) => Promise<I | O>;
/**
 * Runs after the app's step and returns its output, changed or not.
 * `input`: the arguments the app's step got, after every `before` handler.
 * `output`: what the app's step (or the previous `after` handler) returned.
 */
export type IExtensionAfterEventHandler<I extends unknown[], O> = (data: { input: I, output: O }) => Promise<O>;


/**
 * One step of the app that extensions can hook into. `I` is the list of its arguments, `O` what it returns.
 * Handlers of all extensions run in the order they were added.
 */
export interface IExtensionEvent<I extends unknown[], O> {
  /** Adds a handler that runs before the app's step, see {@link IExtensionBeforeEventHandler}. */
  before: (handler: IExtensionBeforeEventHandler<I, O>) => void;
  /** Adds a handler that runs after the app's step, see {@link IExtensionAfterEventHandler}. */
  after: (handler: IExtensionAfterEventHandler<I, O>) => void;
}
