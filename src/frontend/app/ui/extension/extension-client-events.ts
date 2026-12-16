import {ExtensionEvent} from '../../../../common/ExtensionEvent';
import {createExtensionDecorator} from '../../../../common/ExtensionDecorator';
import {defaultQueryKeywords, SearchQueryParser} from '../../../../common/SearchQueryParser';
import {
  ExtensionAutoCompleteInput,
  ExtensionAutoCompleteResult,
  ExtensionClientEvents
} from '../../../../common/entities/extension/IClientUIConfig';
import {extensionSearchKeywords} from './extension-search-keywords';

/**
 * The steps of the app in the browser that client modules of extensions can hook into (`context.events`).
 * One set for the whole page, like `extensionEvents` on the server: a module is never unloaded (a role change reloads the page).
 */
export const extensionClientEvents = {
  search: {
    autoComplete: new ExtensionEvent<[ExtensionAutoCompleteInput], ExtensionAutoCompleteResult>(async ([input]) => {
      // only the handlers need the parsed text, so the app doesn't parse it on every key press otherwise
      try {
        input.query = new SearchQueryParser(defaultQueryKeywords, extensionSearchKeywords()).parse(input.text);
      } catch {
        // half-typed text, e.g. an open quotation mark
        input.query = null;
      }
    })
  }
};

/** What the context of an extension gets: only adding handlers, not running the event. */
export const extensionClientEventsForContext: ExtensionClientEvents = {
  search: {
    autoComplete: {
      before: (handler) => extensionClientEvents.search.autoComplete.before(handler),
      after: (handler) => extensionClientEvents.search.autoComplete.after(handler)
    }
  }
};

/**
 * Runs a method of the app as an extension event, e.g. `@ExtensionDecorator(e => e.search.autoComplete)`.
 * The method returns a promise.
 */
export const ExtensionDecorator = createExtensionDecorator(() => extensionClientEvents);
