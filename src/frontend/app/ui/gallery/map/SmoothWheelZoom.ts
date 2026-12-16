import {DomEvent, Handler, LatLng, Map, Point} from 'leaflet';

/**
 * What the pinch zoom of leaflet uses to zoom continuously; leaflet has no public API for it.
 */
interface MapInternals {
  _stop(): void;

  _moveStart(zoomChanged: boolean, noMoveStart: boolean): void;

  _move(center: LatLng, zoom: number, data: { pinch: boolean, round: boolean }): void;

  _moveEnd(zoomChanged: boolean): void;
}

/**
 * Zooms continuously with the mouse wheel: the one of leaflet makes a separate animation of every step.
 * Always stops at a whole zoom level, where the map tiles are sharp.
 */
export class SmoothWheelZoom extends Handler {
  // the smaller, the faster it gets to the new zoom level
  private static readonly TIME_CONSTANT = 75; // ms
  private static readonly PRECISION = 0.005; // zoom level

  private readonly map: Map & MapInternals;
  private frame: number | null = null; // set while zooming
  private lastFrameTime = 0;
  private zoom = 0;
  private wheelZoom = 0; // where the wheel is, not rounded
  private direction = 0;
  // this place of the map stays under the mouse
  private mouse = new Point(0, 0);
  private place = new LatLng(0, 0);

  constructor(map: Map) {
    super(map);
    this.map = map as Map & MapInternals;
  }

  override addHooks(): void {
    DomEvent.on(this.map.getContainer(), 'wheel', this.onWheel as DomEvent.EventHandlerFn, this);
    // another zoom (e.g. the buttons) takes over
    this.map.on('zoomanim viewprereset unload', this.cancel, this);
    this.map.on('dragstart', this.finish, this);
  }

  override removeHooks(): void {
    DomEvent.off(this.map.getContainer(), 'wheel', this.onWheel as DomEvent.EventHandlerFn, this);
    this.map.off('zoomanim viewprereset unload', this.cancel, this);
    this.map.off('dragstart', this.finish, this);
    this.cancel();
  }

  private onWheel(e: WheelEvent): void {
    DomEvent.stop(e);
    const levels = DomEvent.getWheelDelta(e) / (this.map.options.wheelPxPerZoomLevel ?? 60);
    if (!levels) {
      return;
    }
    if (this.frame === null) {
      this.zoom = this.map.getZoom();
    }
    if (this.frame === null || Math.sign(levels) !== this.direction) {
      this.wheelZoom = this.zoom;
      this.direction = Math.sign(levels);
    }
    this.wheelZoom = Math.max(this.map.getMinZoom(), Math.min(this.map.getMaxZoom(), this.wheelZoom + levels));
    this.mouse = this.map.mouseEventToContainerPoint(e);
    this.place = this.map.containerPointToLatLng(this.mouse);

    if (this.frame === null && this.Target !== this.zoom) {
      this.map._stop(); // panning
      this.map._moveStart(true, false);
      this.lastFrameTime = performance.now();
      this.frame = requestAnimationFrame(this.onFrame);
    }
  }

  // the next whole level in the direction of the wheel
  private get Target(): number {
    return this.direction > 0 ? Math.ceil(this.wheelZoom) : Math.floor(this.wheelZoom);
  }

  private onFrame = (): void => {
    const now = performance.now();
    const left = (this.Target - this.zoom) * Math.exp(-(now - this.lastFrameTime) / SmoothWheelZoom.TIME_CONSTANT);
    this.lastFrameTime = now;
    if (Math.abs(left) < SmoothWheelZoom.PRECISION) {
      this.finish();
      return;
    }
    this.moveTo(this.Target - left);
    this.frame = requestAnimationFrame(this.onFrame);
  };

  private moveTo(zoom: number): void {
    this.zoom = zoom;
    const fromCenter = this.mouse.subtract(this.map.getSize().divideBy(2));
    const center = this.map.unproject(this.map.project(this.place, zoom).subtract(fromCenter), zoom);
    this.map._move(center, zoom, {pinch: true, round: false});
  }

  private finish(): void {
    if (this.frame === null) {
      return;
    }
    this.cancel();
    this.moveTo(this.Target);
    this.map._moveEnd(true);
  }

  private cancel(): void {
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
    }
  }
}
