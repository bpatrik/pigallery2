import {Signal, computed, linkedSignal} from '@angular/core';
import type {ClientExtensionSection} from '../extension.service';
import {UIMediaContentTrigger} from '../../../../../common/entities/extension/IClientUIConfig';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';

/** The places where an element of an extension can show the media itself. */
export type ExtensionMediaContentPlace = 'lightboxContent' | 'mediaTileContent';

/**
 * Which element of an extension shows one media in the place of the app's own (`placements.lightboxContent` or `mediaTileContent`),
 * in the order of `UIMediaContentPlacement`: the `always` ones, the app's own, then (if the browser can't show it)
 * the `error` ones, at last the app's error. One that gives up (or fails) hands the media to the next one.
 * The place of the media (the lightbox, a tile) gets it from `ExtensionMediaContentService`, tells it when its own media failed
 * and gives it to `app-extension-media-content`, which shows the element.
 */
export class ExtensionMediaContent {
  // the place reported that the browser can't show its own media; starts over with the next media
  private readonly reportedFailure = linkedSignal({source: this.media, computation: (): boolean => false});
  /** The browser couldn't show the app's own photo, video or thumbnail of the media. */
  readonly appFailed = computed((): boolean => this.reportedFailure() || !!this.placeFailed?.());
  // the elements of which trigger may show the media now
  private readonly trigger = computed((): UIMediaContentTrigger => this.appFailed() ? 'error' : 'always');
  private readonly candidates = computed((): ClientExtensionSection[] => {
    const trigger = this.trigger();
    return this.sections().filter(s => s.placements[this.place]?.on === trigger);
  });
  // how many of the candidates gave up; starts over with a new media (new candidates) and after the app's error
  private readonly gaveUp = linkedSignal({source: this.candidates, computation: (): number => 0});

  /** The section whose element shows the media now; null: the app shows its own (or its error). */
  readonly section: Signal<ClientExtensionSection | null> = computed(() => this.candidates()[this.gaveUp()] ?? null);
  /** An element of an extension shows the media (a photo can't be zoomed then). */
  readonly shows = computed((): boolean => this.section() !== null);
  /** An `always` element shows the media: the app doesn't load its own. */
  readonly replacesApp = computed((): boolean => this.trigger() === 'always' && this.shows());
  /** Nothing can show the media: the app shows its error. */
  readonly appError = computed((): boolean => this.appFailed() && !this.shows());

  // the <video> that the shown element registered; the element of another section or media has none yet
  private readonly registeredPlayer = linkedSignal({
    source: () => [this.media(), this.section()],
    computation: (): HTMLVideoElement | null => null
  });
  /** The `<video>` of the shown element (`registerPlayer`), for the controls of the lightbox. */
  readonly player = this.registeredPlayer.asReadonly();

  /**
   * @param place - the place of the media
   * @param sections - the sections of the place whose `when` matches the media and the user, in their order
   * @param media - the media of the place
   * @param placeFailed - the place's own media failed, if the place keeps this as a signal (e.g. a thumbnail); see also {@link markAppFailed}
   */
  constructor(readonly place: ExtensionMediaContentPlace,
              private readonly sections: Signal<ClientExtensionSection[]>,
              private readonly media: Signal<MediaDTO | null | undefined>,
              private readonly placeFailed?: Signal<boolean>) {
  }

  /** The browser can't show the app's own photo or video of the media: the `error` elements get it. */
  markAppFailed(): void {
    this.reportedFailure.set(true);
  }

  /**
   * The element of the section can't show the media (it gave up or failed): the next one gets it, or the app.
   * A section that doesn't show the media now (e.g. a late call of a removed element) changes nothing.
   */
  giveUp(section: ClientExtensionSection): void {
    if (this.section() === section) {
      this.gaveUp.update(n => n + 1);
    }
  }

  /** The `<video>` of the shown element. */
  setPlayer(video: HTMLVideoElement): void {
    this.registeredPlayer.set(video);
  }

  /** The shown element is ready for the slideshow: it shows the media itself, or its registered `<video>` can play. */
  isLoaded(): boolean {
    const player = this.player();
    return !player || player.readyState >= 3; // HAVE_FUTURE_DATA
  }
}
