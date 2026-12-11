// The info panel section of the e2e extension (after the file row, only on the photo of 'extension actions'):
// it tells which photo it shows and whether it is marked, and has a text field: the keys typed into it are its own,
// not the lightbox's shortcuts. onChange updates the same element, so the field keeps what was typed.
import type {
  ExtensionClientContext,
  ExtensionElement,
  UIInfoPanelSectionEnvironment
} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';

export default class MediaSection implements ExtensionElement<UIInfoPanelSectionEnvironment> {
  readonly tag = 'e2e-ui-media-section';
  readonly template = '<p class="what"></p><img class="thumbnail" alt="Thumbnail" width="40"><input aria-label="E2E section field">';
  readonly styles = 'p { margin: 0; }';

  onInit(_context: ExtensionClientContext, environment: UIInfoPanelSectionEnvironment): void {
    this.show(environment);
  }

  onChange(environment: UIInfoPanelSectionEnvironment): void {
    this.show(environment);
  }

  private show(environment: UIInfoPanelSectionEnvironment): void {
    const marked = (environment.media.metadata.keywords ?? []).includes('e2e-marked') ? 'yes' : 'no';
    environment.root.querySelector('.what')!.textContent = `E2E media section: ${environment.media.name}, marked: ${marked}`;
    environment.root.querySelector<HTMLImageElement>('.thumbnail')!.src = environment.thumbnailUrl;
  }
}
