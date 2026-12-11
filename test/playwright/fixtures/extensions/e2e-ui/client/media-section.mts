// The media section of the e2e extension, in the info panel (after the file row) and under the lightbox caption, only on the photo of 'extension actions':
// it tells which photo it shows and whether it is marked, and has a text field: the keys typed into it are its own,
// not the lightbox's shortcuts. onChange updates the same element, so the field keeps what was typed.
import type {
  ExtensionClientContext,
  ExtensionElement,
  UIMediaSectionEnvironment
} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';

export default class MediaSection implements ExtensionElement<UIMediaSectionEnvironment> {
  readonly tag = 'e2e-ui-media-section';
  readonly template = '<p class="what"></p><img class="thumbnail" alt="Thumbnail" width="40"><input aria-label="E2E section field">';
  readonly styles = 'p { margin: 0; }';

  onInit(_context: ExtensionClientContext, environment: UIMediaSectionEnvironment): void {
    this.show(environment);
  }

  onChange(environment: UIMediaSectionEnvironment): void {
    this.show(environment);
  }

  private show(environment: UIMediaSectionEnvironment): void {
    const marked = (environment.media.metadata.keywords ?? []).includes('e2e-marked') ? 'yes' : 'no';
    environment.root.querySelector('.what')!.textContent = `E2E media section: ${environment.media.name}, marked: ${marked}`;
    environment.root.querySelector<HTMLImageElement>('.thumbnail')!.src = environment.thumbnailUrl;
  }
}
