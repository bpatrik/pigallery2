// The hover tile section of the e2e extension, only on the photo of 'extension actions': a layer over the whole photo
// while the mouse is over its tile (like a video preview). A click goes through it to the photo.
import type {
  ExtensionClientContext,
  UIMediaSectionData,
  UIMediaSectionElement,
  UIMediaSectionEnvironment
} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';

export default class TileHover implements UIMediaSectionElement {
  readonly tag = 'e2e-ui-tile-hover';
  readonly template = '<p class="what"></p>';
  readonly styles = `
    :host { background: rgba(0, 128, 128, 0.3); }
    .what { position: absolute; left: 0; right: 0; bottom: 40%; margin: 0; text-align: center; color: #fff; overflow-wrap: anywhere; }`;
  private root!: ShadowRoot;

  onInit(_context: ExtensionClientContext, environment: UIMediaSectionEnvironment): void {
    this.root = environment.root;
  }

  onChange({media}: UIMediaSectionData): void {
    this.root.querySelector('.what')!.textContent = 'E2E hover: ' + media.name;
  }
}
