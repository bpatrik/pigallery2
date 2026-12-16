import {IExtensionAfterEventHandler, IExtensionBeforeEventHandler, IExtensionEvent} from './entities/extension/IExtensionEvent';

/**
 * One step of the app that extensions can hook into, on the server and in the browser: `before` handlers can change the input
 * or answer instead of the app, `after` handlers can change the output.
 */

export class ExtensionEvent<I extends unknown[], O> implements IExtensionEvent<I, O> {
  protected beforeHandlers: IExtensionBeforeEventHandler<I, O>[] = [];
  protected afterHandlers: IExtensionAfterEventHandler<I, O>[] = [];

  /**
   * @param prepareInput adds to the input what only the handlers need (e.g. a DB lookup), before the first handler.
   * It only runs if an extension listens, so the app doesn't pay for it otherwise.
   */
  constructor(private readonly prepareInput?: (input: I) => Promise<void>) {
  }

  public before(handler: IExtensionBeforeEventHandler<I, O>): void {
    if (typeof handler !== 'function') {
      throw new Error('ExtensionEvent::before: Handler is not a function');
    }
    this.beforeHandlers.push(handler);
  }

  public after(handler: IExtensionAfterEventHandler<I, O>): void {
    if (typeof handler !== 'function') {
      throw new Error('ExtensionEvent::after: Handler is not a function');
    }
    this.afterHandlers.push(handler);
  }

  /** Whether an extension listens: the app can skip work that only the handlers need. */
  public hasHandlers(): boolean {
    return this.beforeHandlers.length > 0 || this.afterHandlers.length > 0;
  }

  public offAfter(handler: IExtensionAfterEventHandler<I, O>): void {
    this.afterHandlers = this.afterHandlers.filter((h) => h !== handler);
  }

  public offBefore(handler: IExtensionBeforeEventHandler<I, O>): void {
    this.beforeHandlers = this.beforeHandlers.filter((h) => h !== handler);
  }


  public async triggerBefore(input: I, event: { stopPropagation: boolean }): Promise<I | O> {
    if (this.prepareInput && this.hasHandlers()) {
      await this.prepareInput(input);
    }
    let pipe: I | O = input;
    if (this.beforeHandlers && this.beforeHandlers.length > 0) {
      const s = this.beforeHandlers.slice(0);
      for (let i = 0; i < s.length; ++i) {
        if (event.stopPropagation) {
          break;
        }
        pipe = await s[i](pipe as I, event);
      }
    }
    return pipe;
  }

  public async triggerAfter(input: I, output: O): Promise<O> {
    if (this.afterHandlers && this.afterHandlers.length > 0) {
      const s = this.afterHandlers.slice(0);
      for (let i = 0; i < s.length; ++i) {
        output = await s[i]({input, output});
      }
    }
    return output;
  }

}
