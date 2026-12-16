import {IExtensionEvents} from '../IExtension';
import {createExtensionDecorator} from '../../../../common/ExtensionDecorator';
import {extensionEvents} from './ExtensionEvents';

/** Runs a method of the app as an extension event, e.g. `@ExtensionDecorator(e => e.gallery.SearchManager.search)`. */
export const ExtensionDecorator = createExtensionDecorator<IExtensionEvents>(() => extensionEvents);
