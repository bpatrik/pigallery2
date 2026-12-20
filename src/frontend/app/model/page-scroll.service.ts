import {Injectable} from '@angular/core';

/** The scrolls of the page that don't tell which way the user reads: the navbar must not show or hide because of them. */
@Injectable({providedIn: 'root'})
export class PageScrollService {
  /** The scroll handle of the grid (touch screens) is dragged: the navbar stays hidden. */
  handleDragged = false;
  private shift = 0;

  /** The page was scrolled by px to keep the same photos on the screen (e.g. the window of a huge grid moved). */
  shifted(px: number): void {
    this.shift += px;
  }

  /** The px of shifted() since the last call. */
  takeShift(): number {
    const shift = this.shift;
    this.shift = 0;
    return shift;
  }
}
