import {ExtensionEvent} from '../../../../common/ExtensionEvent';
import {createExtensionDecorator} from '../../../../common/ExtensionDecorator';
import {ExtensionClientEvents} from '../../../../common/entities/extension/IClientUIConfig';

/**
 * The steps of the app in the browser that client modules of extensions can hook into (`context.events`).
 * One set for the whole page, like `extensionEvents` on the server: a module is never unloaded (a role change reloads the page).
 */
export const extensionClientEvents: ExtensionClientEvents = {
  search: {
    autoComplete: new ExtensionEvent()
  }
};

/** Runs a method of the app as an extension event, e.g. `@ExtensionDecorator(e => e.search.autoComplete)`. */
export const ExtensionDecorator = createExtensionDecorator(() => extensionClientEvents);
