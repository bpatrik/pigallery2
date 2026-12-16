import {IExtensionEvent} from './entities/extension/IExtensionEvent';
import {ExtensionEvent} from './ExtensionEvent';

/**
 * Makes the decorator that runs a method of the app as an extension event: the server and the browser each make one
 * with their own set of events, e.g. `@ExtensionDecorator(e => e.gallery.SearchManager.search)`.
 * The decorated method knows nothing about extensions.
 */
export const createExtensionDecorator = <E>(getEvents: () => E) =>
  <I extends unknown[], O>(fn: (ee: E) => IExtensionEvent<I, O>) => {
    return (
      target: unknown,
      propertyName: string,
      descriptor: TypedPropertyDescriptor<(...args: I) => Promise<O>>
    ) => {

      const targetMethod = descriptor.value;
      if (!targetMethod) {
        return descriptor;
      }
      descriptor.value = async function(...args: I) {
        const event = fn(getEvents()) as ExtensionEvent<I, O>;
        const eventObj = {stopPropagation: false};
        const input = await event.triggerBefore(args, eventObj);

        // skip the rest of the execution if the before handler asked for stop propagation
        if (eventObj.stopPropagation) {
          return input as O;
        }
        const out = await targetMethod.apply(this, input as I); // without stopPropagation, the before handlers return the input
        return await event.triggerAfter(input as I, out);
      };

      return descriptor;
    };
  };
