// The always visible tile section of the e2e extension: a small badge on every photo of the grid (for users), so every e2e test
// runs with elements on the tiles (scrolling a long folder, clicks that go through them to the photo).
// On the photo of 'extension actions' it also tells whether the photo is marked, and has its own button: a click on it is its own.
import type {
  ExtensionClientContext,
  UIMediaSectionData,
  UIMediaSectionElement,
  UIMediaSectionEnvironment
} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';

const TEST_KEYWORD = 'e2e-extension-actions';

export default class TileBadge implements UIMediaSectionElement {
  readonly tag = 'e2e-ui-tile-badge';
  readonly template = '<span class="label">E2E tile</span><button type="button" class="own" hidden>E2E tile button</button>';
  // the layer is as big as the tile: the badge goes to the bottom left corner, the button to the left edge (the middle stays the photo's).
  // Only the button takes clicks.
  readonly styles = `
    .label { position: absolute; left: 4px; bottom: 4px; max-width: calc(100% - 8px); overflow: hidden; text-overflow: ellipsis;
      white-space: nowrap; font-size: 10px; padding: 0 3px; color: #fff; background: rgba(0, 0, 0, 0.5); }
    .own { position: absolute; left: 4px; top: 50%; font-size: 10px; pointer-events: auto; }
    .own[hidden] { display: none; }`;
  private root!: ShadowRoot;

  onInit(_context: ExtensionClientContext, environment: UIMediaSectionEnvironment): void {
    this.root = environment.root;
    this.root.host.setAttribute('data-place', environment.place);
    let clicks = 0;
    this.root.querySelector('.own')!.addEventListener('click', () => this.root.host.setAttribute('data-clicks', String(++clicks)));
  }

  onChange({media}: UIMediaSectionData): void {
    const keywords = media.metadata.keywords ?? [];
    const onTestPhoto = keywords.includes(TEST_KEYWORD);
    this.root.host.setAttribute('data-media', media.name);
    this.root.querySelector('.label')!.textContent = onTestPhoto ? 'E2E tile, marked: ' + (keywords.includes('e2e-marked') ? 'yes' : 'no') : 'E2E tile';
    this.root.querySelector<HTMLButtonElement>('.own')!.hidden = !onTestPhoto;
  }
}
