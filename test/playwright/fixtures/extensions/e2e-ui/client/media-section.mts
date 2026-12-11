// The media section of the e2e extension, in the info panel (after the file row) and under the lightbox caption, only on the photo of 'extension actions':
// it tells which photo it shows and whether it is marked, and has a text field: the keys typed into it are its own,
// not the lightbox's shortcuts. onChange updates the same element, so the field keeps what was typed.
import type {
  ExtensionClientContext,
  UIMediaSectionData,
  UIMediaSectionElement,
  UIMediaSectionEnvironment
} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';

export default class MediaSection implements UIMediaSectionElement {
  readonly tag = 'e2e-ui-media-section';
  readonly template = '<p class="what"></p><img class="thumbnail" alt="Thumbnail" width="40"><input aria-label="E2E section field">';
  readonly styles = 'p { margin: 0; }';
  private root!: ShadowRoot;

  onInit(_context: ExtensionClientContext, environment: UIMediaSectionEnvironment): void {
    this.root = environment.root;
    // the place, e.g. for a theme or a test
    this.root.host.setAttribute('data-place', environment.place);
  }

  onChange({media, thumbnailUrl}: UIMediaSectionData): void {
    const marked = (media.metadata.keywords ?? []).includes('e2e-marked') ? 'yes' : 'no';
    this.root.querySelector('.what')!.textContent = `E2E media section: ${media.name}, marked: ${marked}`;
    this.root.querySelector<HTMLImageElement>('.thumbnail')!.src = thumbnailUrl;
  }
}
