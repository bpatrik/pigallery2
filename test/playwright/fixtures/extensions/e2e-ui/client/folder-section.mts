// The element of the e2e extension's gallery sections (above the folders, and above the photos of a folder): it tells which page is open
// and how many media it has. onInit keeps the root, onChange shows the page: the first one right after onInit,
// then the next ones (another folder or search, or a reload of the open one).
import type {
  ExtensionClientContext,
  UIGallerySectionData,
  UIGallerySectionElement,
  UIGallerySectionEnvironment
} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';

export default class FolderSection implements UIGallerySectionElement {
  readonly tag = 'e2e-ui-folder-section';
  readonly template = '<p class="where"></p>';
  readonly styles = 'p { margin: 0; }';
  private root!: ShadowRoot;

  onInit(_context: ExtensionClientContext, environment: UIGallerySectionEnvironment): void {
    this.root = environment.root;
  }

  onChange(page: UIGallerySectionData): void {
    const where = page.view === 'search' ? 'Search' : page.view === 'root' ? 'Start page' : 'Folder ' + page.directory;
    // user data with textContent, never in the template
    this.root.querySelector('.where')!.textContent = `E2E section: ${where}, ${page.media.length} media`;
  }
}
