import {Config} from '../../../../common/config/private/Config';
import {PrivateConfigClass} from '../../../../common/config/private/PrivateConfigClass';
import {ServerExtensionsEntryConfig} from '../../../../common/config/private/subconfigs/ServerExtensionsConfig';
import {NavigationLinkConfig} from '../../../../common/config/public/ClientConfig';
import {NavigationLinkTypes} from '../../../../common/config/Enums';
import {Logger} from '../../../Logger';
import {ExtensionConfigWrapper} from './ExtensionConfigWrapper';

const LOG_TAG = '[ExtensionPageLinks]';

/**
 * The navbar tabs (Gallery.NavBar.links) of the extensions' pages. A page gets its tab once:
 * the extension's `linkedPages` remembers it, so the tab is the admin's to rename or remove.
 */
export class ExtensionPageLinks {

  /**
   * Adds a tab for the pages that never had one, to the running and the saved config. Without a new page the config is not written.
   * If it can't be saved, the tabs show until the next restart, which tries again.
   */
  public static async add(extensionId: string, pageIds: string[]): Promise<void> {
    const entry = Config.Extensions.extensions[extensionId] as ServerExtensionsEntryConfig;
    if (pageIds.every(p => entry.linkedPages.includes(p))) {
      return;
    }
    ExtensionPageLinks.addTo(Config, extensionId, pageIds);
    try {
      const original = await ExtensionConfigWrapper.original(false, true);
      ExtensionPageLinks.addTo(original, extensionId, pageIds);
      await original.save();
    } catch (e) {
      Logger.warn(LOG_TAG, `Can't save the navbar tabs of extension "${extensionId}", they show until the next restart:`, e);
    }
  }

  /**
   * Removes the tabs of the extension's pages from the config. Does not save it.
   */
  public static remove(config: PrivateConfigClass, extensionId: string): void {
    const links = config.Gallery.NavBar.links;
    const kept = links.filter(l => !(l.type === NavigationLinkTypes.extensionPage && l.extensionId === extensionId));
    if (kept.length !== links.length) {
      config.Gallery.NavBar.links = kept;
    }
  }

  private static addTo(config: PrivateConfigClass, extensionId: string, pageIds: string[]): void {
    const entry = config.Extensions.extensions[extensionId] as ServerExtensionsEntryConfig;
    const links = config.Gallery.NavBar.links;
    const added = pageIds.filter(p => !entry.linkedPages.includes(p));
    // the tab may be there without its id, e.g. if the extension's folder was deleted by hand and installed again
    const missing = added.filter(p =>
      !links.some(l => l.type === NavigationLinkTypes.extensionPage && l.extensionId === extensionId && l.extensionPageId === p));
    config.Gallery.NavBar.links = [...links,
      ...missing.map(p => new NavigationLinkConfig(NavigationLinkTypes.extensionPage, undefined, undefined, undefined, extensionId, p))];
    entry.linkedPages = [...entry.linkedPages, ...added];
  }
}
