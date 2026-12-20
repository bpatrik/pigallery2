import {GridLayout} from '../GridLayout';
import {MediaDTO} from '../../../../../../common/entities/MediaDTO';

/** The media of a group in a row of the grid (e.g. of a month): where they start and how many they are. */
export interface TimelineGroup<K> {
  key: K;
  count: number;
  line: number; // the line of the grid of its first media
}

/** A group and where it starts on the rail (px). */
export interface TimelinePoint<K> {
  key: K;
  count: number;
  y: number;
}

/** A dot of the rail: its size follows the number of media. */
export interface RailTick {
  y: number; // px from the top of the screen, its middle
  r: number; // px, its radius
  main: boolean; // e.g. a year; the others are its months
  label: string; // empty if there is no room for it
}

interface RailGroup {
  y: number;
  count: number;
  label: string;
}

// how far the main dots are apart at least (px): fewer of them if they would be closer
const MIN_MAIN_PX = 24;
// how far the dots are apart at least (px) on average: fewer (or none of the small ones) if they would be closer
const MIN_DOT_PX = 4;
// the space of a label (px): a label too close to the previous one stays a dot
const MIN_LABEL_PX = 18;
// the labels of the small dots (e.g. months) are further apart: they fill the room the main ones leave
const MIN_SUB_LABEL_PX = 28;
// the years of a main dot of the dates, the finest that has room
const YEAR_STEPS = [1, 5, 10, 50, 100];

/**
 * The timeline next to the scrollbar: a dot where a group of the order starts (e.g. a letter of the names), as big as how many media it has.
 * Where they are follows the media, not the values: a group with many media is long.
 * The dates get years as the main dots and their months as the small ones. If there are too many years, only the round ones
 * (e.g. 2010, 2015) are main dots, like on a ruler: their dot is where that year starts, not where e.g. its decade does
 * (with the newest first, 2019 starts the 2010s: 2012 would be below the dot of 2010).
 * A label goes where it has room: the main ones first, the small ones fill the gaps.
 */
export class ScrollTimeline {

  /** The groups of the grid in its order; a group that comes again later (e.g. another order in the groups) is a new one. */
  static groups<K>(layout: GridLayout, keyOf: (m: MediaDTO) => K | null): TimelineGroup<K>[] {
    const groups: TimelineGroup<K>[] = [];
    layout.lines.forEach((line, i) => line.segments.forEach(s => s.media.forEach(gm => {
      const key = keyOf(gm.media);
      if (key === null) {
        return;
      }
      const last = groups[groups.length - 1];
      if (last && last.key === key) {
        last.count++;
        return;
      }
      groups.push({key, count: 1, line: i});
    })));
    return groups;
  }

  /**
   * The dots of the months (year * 12 + month) where they start on the rail, in the order of the grid.
   * @param length the px from the start to the end of the rail
   * @param avoid where no label goes (the handle and its label): px from the top of the screen and the px around it
   * @param monthName the short name of a month (year * 12 + month)
   */
  static dateTicks(points: TimelinePoint<number>[], length: number, avoid: { y: number, px: number }, monthName: (month: number) => string): RailTick[] {
    if (points.length < 2 || length <= 0) {
      return [];
    }
    const year = (p: TimelinePoint<number>): number => Math.floor(p.key / 12);
    const step = YEAR_STEPS.find(s => length / ScrollTimeline.merge(points, p => ScrollTimeline.floor(year(p), s)).length >= MIN_MAIN_PX) ??
      YEAR_STEPS[YEAR_STEPS.length - 1];
    const mains = ScrollTimeline.yearDots(points, step);
    // the finest smaller step that has room: the months of the years, or the years between the round ones
    const subSteps = step === 1 ? [0] : YEAR_STEPS.slice(0, YEAR_STEPS.indexOf(step));
    let subs: RailGroup[] = [];
    for (const s of subSteps) {
      const groups = s === 0 ? points.map(p => ({y: p.y, count: p.count, label: monthName(p.key)})) : ScrollTimeline.yearDots(points, s);
      if (length / groups.length >= MIN_DOT_PX) {
        subs = groups;
        break;
      }
    }
    // the first one of a main dot is at the main dot
    const mainStarts = new Set(mains.map(m => m.y));
    return ScrollTimeline.place(mains, subs.filter(s => !mainStarts.has(s.y)), avoid);
  }

  /** The dots of the groups of any other order (e.g. the letters of the names), where they start on the rail. See dateTicks(). */
  static labelTicks(points: TimelinePoint<string>[], length: number, avoid: { y: number, px: number }): RailTick[] {
    const groups = ScrollTimeline.merge(points, p => p.key);
    if (groups.length < 2 || length <= 0) {
      return [];
    }
    // too many to fit (e.g. folders): only the ones that are not on the previous one
    let last = -Infinity;
    const shown = groups.filter(g => {
      if (length / groups.length >= MIN_DOT_PX || g.y - last >= MIN_DOT_PX) {
        last = g.y;
        return true;
      }
      return false;
    });
    return ScrollTimeline.place(shown.map(g => ({y: g.y, count: g.count, label: g.key})), [], avoid);
  }

  /** The dots with their size and the labels that have room. */
  private static place(mains: RailGroup[], subs: RailGroup[], avoid: { y: number, px: number }): RailTick[] {
    const labels: number[] = [];
    const room = (y: number, px: number): boolean => Math.abs(y - avoid.y) >= avoid.px && labels.every(l => Math.abs(y - l) >= px);
    const label = (g: RailGroup, px: number): string => {
      if (!g.label || !room(g.y, px)) {
        return '';
      }
      labels.push(g.y);
      return g.label;
    };
    const maxMain = Math.max(1, ...mains.map(m => m.count));
    const mainTicks = mains.map(m => ({y: m.y, r: 2 + 1.5 * Math.sqrt(m.count / maxMain), main: true, label: label(m, MIN_LABEL_PX)}));
    const maxSub = Math.max(1, ...subs.map(s => s.count));
    const subTicks = subs.map(s => ({y: s.y, r: 0.75 + 1.5 * Math.sqrt(s.count / maxSub), main: false, label: label(s, MIN_SUB_LABEL_PX)}));
    return [...subTicks, ...mainTicks];
  }

  /** A dot for the first year of every step (e.g. 2010 of 2010-2014) that has media, where that year starts on the rail. */
  private static yearDots(points: TimelinePoint<number>[], step: number): RailGroup[] {
    const dots: { step: number, year: number, y: number, count: number }[] = [];
    ScrollTimeline.merge(points, p => Math.floor(p.key / 12)).forEach(({key: year, y, count}) => {
      const dot = {step: ScrollTimeline.floor(year, step), year, y, count};
      const last = dots[dots.length - 1];
      if (last?.step !== dot.step) {
        dots.push(dot);
      } else if (year < last.year) {
        dots[dots.length - 1] = dot;
      }
    });
    return dots.map(d => ({y: d.y, count: d.count, label: '' + d.year}));
  }

  /** The start of the step of the year, e.g. 1990 for 1994 in decades. */
  private static floor(year: number, step: number): number {
    return Math.floor(year / step) * step;
  }

  /** The points merged by their key: one where the key changes, with the media of all of them. */
  private static merge<K, P extends TimelinePoint<unknown>>(points: P[], key: (p: P) => K): { key: K, count: number, y: number, first: P }[] {
    const groups: { key: K, count: number, y: number, first: P }[] = [];
    points.forEach(p => {
      const k = key(p);
      const last = groups[groups.length - 1];
      if (last && last.key === k) {
        last.count += p.count;
        return;
      }
      groups.push({key: k, count: p.count, y: p.y, first: p});
    });
    return groups;
  }
}
