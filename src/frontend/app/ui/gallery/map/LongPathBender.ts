import {CRS, LatLngLiteral, Point, point} from 'leaflet';

/**
 * Draws the long jumps of a path (e.g. a flight with only a start and an end point) as an arc.
 * One instance is for all paths of a map: it fans out the arcs between the same two places.
 */
export class LongPathBender {
  // an arc has this many straight pieces
  private static readonly ARC_SEGMENTS = 64;
  // how high an arc is, relative to the distance of its ends
  private static readonly ARC_HEIGHT = 0.15;
  private static readonly ARC_HEIGHT_STEP = 0.05;

  // how often a long jump came up between two places
  private readonly occurrences: Record<string, number> = {};

  /**
   * @param trigger jumps longer than this (in degrees) are bent
   */
  constructor(private readonly trigger: number) {
  }

  private static getKey(a: LatLngLiteral, b: LatLngLiteral): string {
    const PRECISION = 2; // about 1 km
    // sorted: a return flight is between the same places
    return [a, b].map(p => `${p.lat.toFixed(PRECISION)},${p.lng.toFixed(PRECISION)}`).sort().join(';');
  }

  /**
   * Goes the short way around the Earth: a longitude can be out of [-180, 180], but never jumps more than 180 degrees
   */
  private static unwrap(path: LatLngLiteral[]): LatLngLiteral[] {
    let offset = 0;
    return path.map((p, i) => {
      if (i > 0) {
        const diff = p.lng - path[i - 1].lng;
        if (diff > 180) {
          offset -= 360;
        } else if (diff < -180) {
          offset += 360;
        }
      }
      return {lat: p.lat, lng: p.lng + offset};
    });
  }

  /**
   * The points between the two ends. A quadratic Bézier curve on the projected map, so it looks symmetric on the screen.
   */
  private static getArc(start: LatLngLiteral, end: LatLngLiteral, height: number): LatLngLiteral[] {
    const s = CRS.EPSG3857.project(start);
    const e = CRS.EPSG3857.project(end);
    const middle = s.add(e).divideBy(2);
    // perpendicular to the path, as long as the path
    let normal: Point = point(s.y - e.y, e.x - s.x);
    // bend towards the closer pole, like the shortest way on the globe does
    const pole = middle.y >= 0 ? 1 : -1;
    if (normal.y * pole < 0 || (normal.y === 0 && normal.x < 0)) {
      normal = normal.multiplyBy(-1);
    }
    // the curve gets half as high as its control point
    const control = middle.add(normal.multiplyBy(height * 2));

    const arc: LatLngLiteral[] = [];
    for (let i = 1; i < LongPathBender.ARC_SEGMENTS; ++i) {
      const t = i / LongPathBender.ARC_SEGMENTS;
      const p = s.multiplyBy((1 - t) * (1 - t))
        .add(control.multiplyBy(2 * t * (1 - t)))
        .add(e.multiplyBy(t * t));
      const {lat, lng} = CRS.EPSG3857.unproject(p);
      arc.push({lat, lng});
    }
    return arc;
  }

  /**
   * Returns the lines to draw: one, or two if the path crosses the 180th meridian:
   * one at each side of the map, so both ends reach their place.
   */
  public bend(path: LatLngLiteral[]): LatLngLiteral[][] {
    const unwrapped = LongPathBender.unwrap(path);
    const line = unwrapped.flatMap((p, i): LatLngLiteral[] => {
      if (i === 0) {
        return [p];
      }
      const prev = unwrapped[i - 1];
      if (Math.hypot(p.lat - prev.lat, p.lng - prev.lng) <= this.trigger) {
        return [p];
      }
      return [...LongPathBender.getArc(prev, p, this.nextHeight(path[i - 1], path[i])), p];
    });

    const lines = [line];
    if (line.some(p => p.lng > 180)) {
      lines.push(line.map(p => ({lat: p.lat, lng: p.lng - 360})));
    }
    if (line.some(p => p.lng < -180)) {
      lines.push(line.map(p => ({lat: p.lat, lng: p.lng + 360})));
    }
    return lines;
  }

  private nextHeight(a: LatLngLiteral, b: LatLngLiteral): number {
    const key = LongPathBender.getKey(a, b);
    const occurrence = this.occurrences[key] ?? 0;
    this.occurrences[key] = occurrence + 1;
    // 0, 1, 2, 3, 4, ... -> 0, 1, -1, 2, -2, ...
    const step = (occurrence % 2 === 1 ? 1 : -1) * Math.floor((occurrence + 1) / 2);
    return LongPathBender.ARC_HEIGHT + step * LongPathBender.ARC_HEIGHT_STEP;
  }
}
