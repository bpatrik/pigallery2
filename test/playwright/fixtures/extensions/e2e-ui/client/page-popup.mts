// The element popup of the e2e extension's gallery action ('Note the page', in the gallery navbar): no framework.
// It gets the page that is open (`content`: the folder or search, its media, sub-folders and other files) and submits a note about it.
import type {
  ExtensionClientContext,
  ExtensionElement,
  UIGalleryActionElementEnvironment
} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';
import type {PopupNote} from './types.mjs';

export default class PagePopup implements ExtensionElement<UIGalleryActionElementEnvironment<PopupNote>> {
  readonly tag = 'e2e-ui-page-popup';
  readonly template = `
    <p class="where"></p>
    <p class="other-files"></p>
    <label>Page note <input name="note"></label>
    <button type="button" class="save">Save the page note</button>
    <button type="button" class="cancel">Cancel</button>`;

  onInit(_context: ExtensionClientContext, ui: UIGalleryActionElementEnvironment<PopupNote>): void {
    const find = <E extends Element>(selector: string): E => ui.root.querySelector<E>(selector)!;
    const page = ui.content;
    const where = page.view === 'search' ? 'Search' : page.view === 'root' ? 'Start page' : 'Folder ' + page.directory;
    // user data with textContent, never in the template
    find('.where').textContent = `${where}: ${page.media.length} media, ${page.directories.length} folders`;
    find('.other-files').textContent = 'Other files: ' + page.metaFiles.map(f => f.name).sort().join(', ');
    find<HTMLButtonElement>('.save').onclick = () => ui.submit({note: find<HTMLInputElement>('input').value}).catch(() => undefined);
    find<HTMLButtonElement>('.cancel').onclick = () => ui.close();
  }
}
