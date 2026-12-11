// The content element of the e2e extension (placements.lightboxContent and mediaTileContent, on: 'error'): it shows a video
// that the browser can't play (the broken .mkv of 'extension actions/playback'). In the lightbox it plays a small test video of its assets
// and registers it, so the lightbox's controls drive it; on the tile (no thumbnail can be made of it) it shows a label.
import type {
  ExtensionClientContext,
  UIMediaContentElement,
  UIMediaContentEnvironment,
  UIMediaSectionData
} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';

export default class MediaPlayer implements UIMediaContentElement {
  readonly tag = 'e2e-ui-media-player';
  // muted: the browser lets a muted video start on its own
  readonly template = '<video playsinline muted></video><span class="label">E2E content</span>';
  readonly styles = `
    :host, video { display: block; width: 100%; height: 100%; object-fit: contain; background: #000; }
    .label { position: absolute; left: 4px; top: 4px; font-size: 10px; color: #fff; }`;
  private environment!: UIMediaContentEnvironment;

  onInit(_context: ExtensionClientContext, environment: UIMediaContentEnvironment): void {
    this.environment = environment;
    environment.root.host.setAttribute('data-place', environment.place);
  }

  onChange({media}: UIMediaSectionData): void {
    const host = this.environment.root.host;
    host.setAttribute('data-media', media.name);
    const video = this.environment.root.querySelector('video')!;
    if (this.environment.place === 'mediaTileContent') {
      video.hidden = true;
      return;
    }
    video.onerror = (): void => this.environment.giveUp();
    video.src = new URL('./assets/playable.webm', import.meta.url).href;
    this.environment.registerPlayer(video);
    video.play().catch(() => undefined);
  }

  // stop what it started
  onDestroy(): void {
    const video = this.environment.root.querySelector('video')!;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}
