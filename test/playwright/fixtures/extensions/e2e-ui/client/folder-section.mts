// The element of the e2e extension's gallery sections (above the folders, and above the photos of a folder): it tells which page is open
// and how many media it has. The default export is an ExtensionElement of the gallery's environment:
// onInit shows the first page, onChange the next ones (another folder or search, or a reload of the open one).
import type {
  ExtensionClientContext,
  ExtensionElement,
  UIGallerySectionEnvironment
} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';

export default class FolderSection implements ExtensionElement<UIGallerySectionEnvironment> {
  readonly tag = 'e2e-ui-folder-section';
  readonly template = '<p class="where"></p>';
  readonly styles = 'p { margin: 0; }';

  onInit(_context: ExtensionClientContext, environment: UIGallerySectionEnvironment): void {
    this.show(environment);
  }

  onChange(environment: UIGallerySectionEnvironment): void {
    this.show(environment);
  }

  private show(environment: UIGallerySectionEnvironment): void {
    const page = environment.view === 'search' ? 'Search' : environment.view === 'root' ? 'Start page' : 'Folder ' + environment.directory;
    // user data with textContent, never in the template
    environment.root.querySelector('.where')!.textContent = `E2E section: ${page}, ${environment.media.length} media`;
  }
}
