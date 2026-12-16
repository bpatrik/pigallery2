import {IExtensionEvent, IExtensionEvents} from '../IExtension';
import {ExtensionEvent} from '../../../../common/ExtensionEvent';
import {ExtensionResourceTracker} from './ExtensionResourceTracker';

/**
 * The events as one extension sees them: it forwards to the shared events and registers every handler
 * in the extension's resource tracker, so they are removed when the extension is cleaned up (e.g. on reload).
 */
export class ExtensionEventsTracker {
  public readonly events: IExtensionEvents;

  constructor(events: IExtensionEvents, private readonly resources: ExtensionResourceTracker) {
    this.events = this.wrap(events, 'events') as IExtensionEvents;
  }

  private wrap(node: unknown, path: string): unknown {
    if (node instanceof ExtensionEvent) {
      const event = node as ExtensionEvent<unknown[], unknown>;
      const tracked: IExtensionEvent<unknown[], unknown> = {
        before: (handler) => {
          this.resources.track(path + '.before', () => event.before(handler), () => event.offBefore(handler));
        },
        after: (handler) => {
          this.resources.track(path + '.after', () => event.after(handler), () => event.offAfter(handler));
        }
      };
      return tracked;
    }
    return Object.fromEntries(Object.entries(node as Record<string, unknown>).map(([k, v]) => [k, this.wrap(v, path + '.' + k)]));
  }
}
