import {Component, DestroyRef, ViewEncapsulation, computed, effect, inject, input, output, untracked} from '@angular/core';
import {ElementComponent} from '../element/element.component';
import type {ClientExtensionSection} from '../extension.service';
import type {ExtensionMediaContent} from './extension-media-content';
import {Media} from '../../gallery/Media';
import {UIMediaContentEnvironment, UIMediaSectionData} from '../../../../../common/entities/extension/IClientUIConfig';

type Environment = Omit<UIMediaContentEnvironment, 'root'>;

/**
 * The element of an extension that shows a media in the place of the app's own (its {@link ExtensionMediaContent} picks it),
 * as big as the media. A new element for every section and media; a failing one leaves no trace, it only gives up.
 * The `<video>` it registers gets the loop setting, and its events are passed on, so the lightbox's controls follow it.
 */
@Component({
  selector: 'app-extension-media-content',
  templateUrl: './media-content.component.html',
  styleUrl: './media-content.component.css',
  // the elements of extensions are created outside Angular: only plain CSS reaches them, see the CSS file
  encapsulation: ViewEncapsulation.None,
  imports: [ElementComponent]
})
export class MediaContentComponent {
  readonly content = input.required<ExtensionMediaContent>();
  readonly gridMedia = input.required<Media>();
  /** The loop setting of the lightbox, for the registered `<video>`. */
  readonly loop = input(false);
  /** The registered `<video>` played, paused or changed its volume. */
  readonly playerStateChange = output<void>();
  /** The registered `<video>` played on. */
  readonly playerProgress = output<void>();
  /** The element gave up or failed: the next one, the app's own media or its error shows the media now. */
  readonly gaveUp = output<void>();

  /** The shown section with what the element's `onInit` gets besides its root: a new one for every section and media, so a new element. */
  readonly shown = computed((): { section: ClientExtensionSection, environment: Environment } | null => {
    const content = this.content();
    const section = content.section();
    this.gridMedia();
    if (!section) {
      return null;
    }
    const environment: Environment = {
      place: content.place,
      registerPlayer: (video: HTMLVideoElement): void => {
        if (!this.isCurrent(environment)) {
          return;
        }
        if (!(video instanceof HTMLVideoElement)) {
          console.error(`Extension ${section.extensionId}: registerPlayer() needs a <video> element`, video);
          return;
        }
        content.setPlayer(video);
      },
      giveUp: (): void => {
        if (this.isCurrent(environment)) {
          this.onGaveUp(section);
        }
      }
    };
    return {section, environment};
  });

  /** What the element's `onChange` gets: the media, and the thumbnail the place has, so the browser has it already. */
  readonly data = computed((): UIMediaSectionData => {
    const gridMedia = this.gridMedia();
    return {media: gridMedia.media, thumbnailUrl: gridMedia.getThumbnailPath()};
  });

  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.destroyed = true);
    // the controls follow the registered <video> like the app's own
    effect((onCleanup) => {
      const player = this.content().player();
      if (!player) {
        return;
      }
      const onState = (): void => this.playerStateChange.emit();
      const onProgress = (): void => this.playerProgress.emit();
      const stateEvents = ['play', 'pause', 'volumechange'];
      stateEvents.forEach(e => player.addEventListener(e, onState));
      player.addEventListener('timeupdate', onProgress);
      untracked(() => this.playerStateChange.emit());
      onCleanup(() => {
        stateEvents.forEach(e => player.removeEventListener(e, onState));
        player.removeEventListener('timeupdate', onProgress);
      });
    });
    effect(() => {
      const player = this.content().player();
      if (player) {
        player.loop = this.loop();
      }
    });
  }

  onGaveUp(section: ClientExtensionSection): void {
    this.content().giveUp(section);
    this.gaveUp.emit();
  }

  // a removed element (e.g. after next) may still call back late: only the shown one counts
  private isCurrent(environment: Environment): boolean {
    return !this.destroyed && untracked(this.shown)?.environment === environment;
  }
}
