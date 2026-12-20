import {Component, LOCALE_ID, OnDestroy, computed, inject, input, output, signal} from '@angular/core';
import {formatDate} from '@angular/common';
import {NgIconComponent} from '@ng-icons/core';
import {GridLayout} from '../GridLayout';
import {GridScroller} from '../GridScroller';
import {GallerySortingService, ScrollLabelFn} from '../../navigator/sorting.service';
import {GroupByTypes} from '../../../../../../common/entities/SortingMethods';
import {PageHelper} from '../../../../model/page.helper';
import {ScrollRestorationService} from '../../../../model/scroll-restoration.service';
import {PageScrollService} from '../../../../model/page-scroll.service';
import {RailTick, ScrollTimeline, TimelineGroup} from './ScrollTimeline';

/**
 * The label of the first visible photo of the grid (e.g. its month), next to the scrollbar thumb while the page scrolls (#1209).
 * On a touch screen it is also a handle to drag the page with, like the thumb of a scrollbar.
 * While the page is sought (scrolled fast or the handle dragged), a timeline of the groups of the order (e.g. years and months)
 * fades in next to the scrollbar (or the handle).
 */
@Component({
  selector: 'app-gallery-grid-scroll-label',
  host: {
    '(window:scroll)': 'onScroll()'
  },
  templateUrl: './scroll-label.grid.gallery.component.html',
  styleUrl: './scroll-label.grid.gallery.component.css',
  imports: [NgIconComponent]
})
export class GalleryGridScrollLabelComponent implements OnDestroy {
  private sortingService = inject(GallerySortingService);
  private scrollRestoration = inject(ScrollRestorationService);
  private pageScroll = inject(PageScrollService);
  private locale = inject(LOCALE_ID);

  readonly layout = input.required<GridLayout | null>();
  readonly scroller = input.required<GridScroller>();
  /** The handle got grabbed (true) or released (false). */
  readonly dragChange = output<boolean>();

  public readonly GroupByTypes = GroupByTypes;
  // no scrollbar thumb to drag on a phone: the label is a handle there
  readonly touchOnly = typeof window.matchMedia === 'function' && window.matchMedia('(hover: none)').matches;
  readonly scrollLabel = signal<ScrollLabel | null>(null);
  // false while the label fades out after the scroll stopped (the CSS fades it); it is removed after that
  readonly shown = signal(false);
  // the timeline fades in (CSS) once the page is sought, and stays until the label hides
  readonly railShown = signal(false);
  // the top of the dragged handle on the screen; null if it is not dragged
  readonly dragTop = signal<number | null>(null);
  readonly dragging = computed(() => this.dragTop() !== null);
  // the dragged handle: where the finger holds it, and where the handle and the page were when it was grabbed
  private drag: { pointerId: number, offset: number, startTop: number, startScrollY: number } | null = null;
  // the groups of the grid for the timeline: its months when it is ordered by date, otherwise the labels (e.g. the first letters)
  private readonly timelineGroups = computed((): { months: boolean, groups: TimelineGroup<number | string>[] } => {
    const layout = this.layout();
    const labelFn = this.labelFn();
    if (!layout || !labelFn) {
      return {months: false, groups: []};
    }
    const month = labelFn.month;
    return month ? {months: true, groups: ScrollTimeline.groups(layout, month)} :
      {months: false, groups: ScrollTimeline.groups(layout, m => m.metadata ? labelFn.label(m) || null : null)};
  });
  // how fast the page is scrolled: the px it scrolled, fading with SEEK_DECAY_MS; the timeline shows when it is fast (seeking, not reading)
  private seek = 0;
  private seekTime = 0;
  private seekScrollY = PageHelper.ScrollY;
  private frame: number | null = null;
  private hideTimer: number | null = null;
  private removeTimer: number | null = null;

  ngOnDestroy(): void {
    this.pageScroll.handleDragged = false;
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
    }
    this.clearTimers();
  }

  onScroll(): void {
    const now = performance.now();
    const scrollY = PageHelper.ScrollY;
    this.seek = this.seek * Math.exp(-(now - this.seekTime) / SEEK_DECAY_MS) + Math.abs(scrollY - this.seekScrollY);
    this.seekTime = now;
    this.seekScrollY = scrollY;
    if (this.frame !== null) {
      return;
    }
    // a browser back or forward scrolls the page itself (#1308), the user did not scroll
    if (this.scrollRestoration.restoreTarget() !== null || (!this.touchOnly && !this.labelFn())) {
      this.seek = 0;
      this.remove();
      return;
    }
    this.frame = window.requestAnimationFrame((): void => {
      this.frame = null;
      this.update();
    });
  }

  onHandlePointerDown(event: PointerEvent): void {
    const label = this.scrollLabel();
    if (!label?.handle) {
      return;
    }
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture?.(event.pointerId);
    const top = handle.getBoundingClientRect().top;
    const startTop = Math.min(window.innerHeight - handle.offsetHeight, Math.max(label.navbarBottom, top));
    // the drag is a big jump of the page: it starts from where a big jump shows what the screen shows
    this.drag = {pointerId: event.pointerId, offset: event.clientY - top, startTop, startScrollY: this.scroller().bigJumpStart()};
    this.pageScroll.handleDragged = true;
    this.dragTop.set(startTop);
    this.dragChange.emit(true);
    // the timeline at once: the handle is grabbed to seek
    this.update();
  }

  /** The handle follows the finger and scrolls the page, like the thumb of a scrollbar. */
  onHandlePointerMove(event: PointerEvent): void {
    const label = this.scrollLabel();
    if (!this.drag || event.pointerId !== this.drag.pointerId || !label) {
      return;
    }
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    // the drag hides the navbar: the whole screen is the track, also until it is hidden
    const track = {top: 0, bottom: window.innerHeight - handle.offsetHeight};
    if (track.bottom <= track.top) {
      return;
    }
    const top = Math.min(track.bottom, Math.max(track.top, event.clientY - this.drag.offset));
    // at the top of the page the navbar is shown: the handle stays below it
    this.dragTop.set(Math.max(top, label.navbarBottom));
    this.scroller().bigJumpTo(GalleryGridScrollLabelComponent.dragScrollY(top, track, this.drag, PageHelper.MaxScrollY));
  }

  onHandlePointerUp(event: PointerEvent): void {
    if (!this.drag || event.pointerId !== this.drag.pointerId) {
      return;
    }
    this.drag = null;
    this.dragTop.set(null);
    this.dragChange.emit(false);
    // the scroll event of the last move comes with the next frame, before this
    window.requestAnimationFrame((): void => {
      if (!this.drag) {
        this.pageScroll.handleDragged = false;
      }
    });
    this.hideLater();
  }

  /**
   * Where the page is when the handle is at top, between the ends of its track.
   * Grabbing the handle does not move the page, also where the handle is not exactly where a scrollbar thumb would be
   * (below the navbar, a huge grid): at its start the page is where it was, above it the page scrolls up to its top,
   * below it down to its end.
   */
  private static dragScrollY(top: number, track: { top: number, bottom: number }, start: { startTop: number, startScrollY: number }, maxScrollY: number): number {
    const {startTop, startScrollY} = start;
    if (top < startTop) {
      return startScrollY * (top - track.top) / (startTop - track.top);
    }
    if (top > startTop) {
      return startScrollY + (maxScrollY - startScrollY) * (top - startTop) / (track.bottom - startTop);
    }
    return startScrollY;
  }

  /**
   * The middle of the scrollbar thumb on the screen. A classic scrollbar (Windows) has an arrow button at both ends,
   * about as high as the bar is wide, and the thumb is at least a bit higher (measured on Chrome on Windows: 20px of a 15px bar);
   * an overlay scrollbar has no width.
   * Between the buttons, the thumb is as much of the track as the screen is of the page.
   */
  private static thumbCenter(scrollY: number, maxScrollY: number): number {
    const screen = window.innerHeight;
    const width = document.documentElement.clientWidth;
    const bar = width > 0 ? Math.max(0, window.innerWidth - width) : 0;
    const track = screen - 2 * bar;
    const thumb = Math.max(bar * 4 / 3, track * screen / (maxScrollY + screen));
    return bar + Math.min(1, Math.max(0, scrollY / maxScrollY)) * (track - thumb) + thumb / 2;
  }

  private labelFn(): ScrollLabelFn | null {
    return this.sortingService.getScrollLabelFn(this.sortingService.sorting(), this.sortingService.grouping());
  }

  private update(): void {
    const maxScrollY = PageHelper.MaxScrollY;
    const labelFn = this.labelFn();
    const navbarBottom = PageHelper.NavbarBottom;
    // the first photo that is not scrolled out at the top or hidden behind the navbar
    const media = this.layout()?.firstMediaAt(this.scroller().screenTop() + navbarBottom) ?? null;
    const text = labelFn && media?.metadata ? labelFn.label(media) : '';
    // on a touch screen it is the handle to drag the page, also without a label; only for long pages
    const handle = this.touchOnly && maxScrollY > window.innerHeight * HANDLE_MIN_SCREENS;
    if (maxScrollY <= 0 || (!text && !handle)) {
      this.remove();
      return;
    }
    const order = labelFn?.order ?? null;
    const rating = text && order === GroupByTypes.Rating ? parseInt(text, 10) : null;
    // the top of the track of the handle, see onHandlePointerMove()
    const trackTop = this.drag ? 0 : navbarBottom;
    const railY = this.railY(maxScrollY, trackTop);
    // the dragged handle is a big jump: on a touch screen it is where a big jump to the screen would put it, like the timeline
    const thumbCenter = this.touchOnly ? railY(this.scroller().bigJumpStart() / maxScrollY) :
      GalleryGridScrollLabelComponent.thumbCenter(PageHelper.ScrollY, maxScrollY);
    // sought: a screen in about SEEK_DECAY_MS (reading scrolls less), or the handle is grabbed
    if (this.drag || this.seek >= window.innerHeight * SEEK_SCREENS) {
      this.railShown.set(true);
    }
    this.scrollLabel.set({
      text,
      order,
      handle,
      // like the group header of the rating
      stars: rating === null ? [] : [0, 1, 2, 3, 4].map(i => i < rating),
      thumbCenter,
      navbarBottom,
      rail: this.railShown() ? this.rail(railY, maxScrollY, navbarBottom, thumbCenter) : null
    });
    this.shown.set(true);
    this.hideLater();
  }

  /**
   * Where the scrollbar thumb (or on a touch screen the handle) is, when the page is at this ratio (0-1) of its scroll:
   * px from the top of the screen, its middle.
   */
  private railY(maxScrollY: number, trackTop: number): (ratio: number) => number {
    const ratio = (r: number): number => Math.min(1, Math.max(0, r));
    if (!this.touchOnly) {
      return (r: number): number => GalleryGridScrollLabelComponent.thumbCenter(ratio(r) * maxScrollY, maxScrollY);
    }
    // the track of the dragged handle, see onHandlePointerMove()
    const handle = HANDLE_HEIGHT_REM * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
    const length = Math.max(0, window.innerHeight - trackTop - handle);
    return (r: number): number => trackTop + handle / 2 + ratio(r) * length;
  }

  /**
   * The timeline: a dot where a group (e.g. a month) starts, at where the thumb (or the handle) is when its first photo is at the top of the screen.
   * Only on long pages.
   */
  private rail(railY: (ratio: number) => number, maxScrollY: number, navbarBottom: number, thumbCenter: number): ScrollRail | null {
    const layout = this.layout();
    const {months, groups} = this.timelineGroups();
    if (!layout || groups.length < 2 || maxScrollY <= window.innerHeight * HANDLE_MIN_SCREENS) {
      return null;
    }
    const scroller = this.scroller();
    // the first photo is at the top of the screen, below the navbar, like the label shows it
    const y = (line: number): number => railY(scroller.bigJumpPageY(layout.top(line) - navbarBottom) / maxScrollY);
    const top = railY(0);
    const bottom = railY(1);
    const avoid = {y: thumbCenter, px: RAIL_LABEL_AVOID_PX};
    const ticks = months ?
      ScrollTimeline.dateTicks(groups.map(g => ({key: g.key as number, count: g.count, y: y(g.line)})), bottom - top, avoid,
        (month: number) => formatDate(Date.UTC(Math.floor(month / 12), month % 12, 1), 'MMM', this.locale, 'UTC')) :
      ScrollTimeline.labelTicks(groups.map(g => ({key: '' + g.key, count: g.count, y: y(g.line)})), bottom - top, avoid);
    return ticks.length ? {top, bottom, ticks} : null;
  }

  /** A while after the scroll stopped, the label and the timeline fade out (CSS), then they are removed. */
  private hideLater(): void {
    this.clearTimers();
    this.hideTimer = window.setTimeout((): void => {
      this.hideTimer = null;
      if (this.drag) {
        return;
      }
      this.shown.set(false);
      this.railShown.set(false);
      this.seek = 0;
      this.removeTimer = window.setTimeout((): void => {
        this.removeTimer = null;
        this.scrollLabel.set(null);
      }, FADE_OUT_MS);
    }, this.touchOnly ? HANDLE_VISIBLE_MS : LABEL_VISIBLE_MS);
  }

  /** At once, without a fade (e.g. the page is too short or a browser back scrolls it). */
  private remove(): void {
    this.clearTimers();
    this.shown.set(false);
    this.railShown.set(false);
    this.scrollLabel.set(null);
  }

  private clearTimers(): void {
    if (this.hideTimer !== null) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.removeTimer !== null) {
      clearTimeout(this.removeTimer);
      this.removeTimer = null;
    }
  }
}

const LABEL_VISIBLE_MS = 1000;
// longer on a touch screen: it is there to be grabbed
const HANDLE_VISIBLE_MS = 2000;
// a page shorter than this many screens scrolls well without the handle
const HANDLE_MIN_SCREENS = 3;
// the height of the handle, like in the CSS
const HANDLE_HEIGHT_REM = 2.75;
// no label of the timeline this close (px) to the middle of the handle: the label of the handle is there
const RAIL_LABEL_AVOID_PX = 26;
// how fast the scroll speed fades (ms): the px scrolled this long ago count about a third
const SEEK_DECAY_MS = 500;
// the timeline fades in when the page scrolled this many screens in about SEEK_DECAY_MS:
// reading scrolls less, a fling or the scrollbar thumb goes further
const SEEK_SCREENS = 1;
// how long the label and the timeline fade out, like in the CSS
const FADE_OUT_MS = 300;

interface ScrollRail {
  top: number; // px from the top of the screen, where the rail starts
  bottom: number;
  ticks: RailTick[];
}

interface ScrollLabel {
  text: string;
  order: ScrollLabelFn['order'] | null;
  handle: boolean; // it can be dragged
  stars: boolean[]; // filled or not, for the rating order
  thumbCenter: number; // px from the top of the screen, the middle of the scrollbar thumb
  navbarBottom: number; // px, the label stays below the navbar
  rail: ScrollRail | null; // the timeline of the groups (e.g. years and months); only once the page is sought, on long pages
}
