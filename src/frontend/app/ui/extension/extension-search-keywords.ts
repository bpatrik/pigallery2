import {signal} from '@angular/core';
import {getInjectedUIExtensionConfigs} from '../../model/server-inject';

/**
 * The search keywords of the extensions (e.g. 'similar' for `similar:(red car)`), for the search box and the query builder.
 * ExtensionService keeps it up to date with the UI config of the user; on its own it has the one the page came with.
 * Not a service: the extension events read it outside of Angular's injection (see extension-client-events.ts).
 */
export const extensionSearchKeywords = signal<string[]>(
  // a page cached from before search keywords has none
  (getInjectedUIExtensionConfigs() ?? []).flatMap(c => c.searchKeywords ?? []));
