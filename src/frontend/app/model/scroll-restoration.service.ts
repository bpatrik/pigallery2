import {Injectable, inject} from '@angular/core';
import {NavigationEnd, NavigationStart, Router} from '@angular/router';

/**
 * Restores the scroll position of a page on browser back and forward (#1308).
 *
 * The browser can't do it: it scrolls right on popstate, but the gallery renders its photos later and only as many rows
 * as the screen needs, so the page is too short there and stays at the top. Its scroll also beat the lightbox, which
 * scrolls the grid to the last shown photo when back closes it (#1310).
 * This service remembers the position of each history entry, and the page that renders the content (the grid)
 * scrolls there once it rendered enough. The grid saves the position in itself (see setScrollPosition()): what is above it
 * (e.g. the sections of extensions) can render later on the page that comes back, the screen still shows the same photos.
 * The page can render more than once until it shows the right content (e.g. it keeps showing the previous search
 * while the folder loads), so the target stays until the user scrolls, taps or types, or navigates again.
 * Only a change of the path is restored: the query params (e.g. the lightbox ?p=, sorting) keep the page where it is.
 * A page opened any other way (a link, a button) starts at its top.
 */
@Injectable({providedIn: 'root'})
export class ScrollRestorationService {
  private static readonly USER_INPUTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
  private router = inject(Router);
  // scroll position of each history entry, by the id of the navigation that created the entry
  private readonly positions = new Map<number, number>();
  private lastId = 0;
  private lastPath: string | null = null;
  private restoring: { id: number, y: number } | null = null;
  private target: number | null = null;
  private scrollPosition: (() => number) | null = null;

  constructor() {
    history.scrollRestoration = 'manual';
    this.router.events.subscribe((e): void => {
      if (e instanceof NavigationStart) {
        this.positions.set(this.lastId, this.scrollPosition?.() ?? window.scrollY);
        this.clearTarget();
        const restoredId = e.restoredState?.navigationId;
        this.restoring = e.navigationTrigger === 'popstate' && restoredId !== undefined &&
        ScrollRestorationService.path(e.url) !== this.lastPath ?
          {id: e.id, y: this.positions.get(restoredId) ?? 0} : null;
      } else if (e instanceof NavigationEnd) {
        const path = ScrollRestorationService.path(e.urlAfterRedirects);
        const newPage = path !== this.lastPath;
        this.lastId = e.id;
        this.lastPath = path;
        if (this.restoring?.id === e.id) {
          this.setTarget(this.restoring.y);
        } else if (newPage) {
          // its content may replace the previous one right away (e.g. a cached search): the page would keep its scroll position
          window.scrollTo({left: window.scrollX, top: 0, behavior: 'instant'});
        }
        this.restoring = null;
      }
    });
  }

  private static path(url: string): string {
    return url.split(/[?#]/)[0];
  }

  /**
   * The scroll position to restore after a browser back or forward; null if there is nothing to restore.
   * It stays until the user scrolls, taps or types, or navigates again.
   */
  restoreTarget(): number | null {
    return this.target;
  }

  /**
   * The position to save instead of the scroll position of the page, and so the one restoreTarget() gives:
   * the grid saves where the screen is in the grid (0 is its top, also in the whole of a huge grid, see GridScrollWindow).
   * The grid sets it while it is shown.
   */
  setScrollPosition(position: () => number): void {
    this.scrollPosition = position;
  }

  /** Clears the position that setScrollPosition() set, if no other grid set its own since. */
  clearScrollPosition(position: () => number): void {
    if (this.scrollPosition === position) {
      this.scrollPosition = null;
    }
  }

  private setTarget(y: number): void {
    this.target = y;
    ScrollRestorationService.USER_INPUTS.forEach(type => window.addEventListener(type, this.clearTarget, {capture: true, passive: true}));
  }

  private clearTarget = (): void => {
    this.target = null;
    ScrollRestorationService.USER_INPUTS.forEach(type => window.removeEventListener(type, this.clearTarget, {capture: true}));
  };
}
