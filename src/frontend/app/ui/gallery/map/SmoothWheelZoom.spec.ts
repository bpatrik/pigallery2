import {Map, map} from 'leaflet';
import {SmoothWheelZoom} from './SmoothWheelZoom';

describe('SmoothWheelZoom', () => {
  let element: HTMLElement;
  let leafletMap: Map;
  let zooms: number[];
  let zoomEnds: number;

  beforeEach(() => {
    vi.useFakeTimers();
    // jsdom has no layout: the map gets its size here
    element = document.createElement('div');
    Object.defineProperty(element, 'clientWidth', {value: 1000});
    Object.defineProperty(element, 'clientHeight', {value: 800});
    leafletMap = map(element, {center: [47.5, 19], zoom: 5, maxZoom: 18, scrollWheelZoom: false, zoomAnimation: false});
    new SmoothWheelZoom(leafletMap).enable();
    zooms = [];
    zoomEnds = 0;
    leafletMap.on('zoom', () => zooms.push(leafletMap.getZoom()));
    leafletMap.on('zoomend', () => zoomEnds++);
  });

  afterEach(() => {
    leafletMap.remove();
    vi.useRealTimers();
  });

  const wheel = (deltaY: number): void => {
    element.dispatchEvent(new WheelEvent('wheel', {deltaY, clientX: 200, clientY: 100, cancelable: true}));
  };

  it('should zoom continuously to the next whole level', async () => {
    wheel(-100);
    await vi.advanceTimersByTimeAsync(2000);
    expect(leafletMap.getZoom()).toBe(6);
    expect(zoomEnds).toBe(1);
    expect(zooms.length).toBeGreaterThan(10);
    expect(zooms).toEqual(zooms.slice().sort((a, b) => a - b));
  });

  it('should make one zoom of several steps', async () => {
    for (let i = 0; i < 4; i++) {
      wheel(-100);
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(2000);
    expect(leafletMap.getZoom()).toBeGreaterThan(6);
    expect(Number.isInteger(leafletMap.getZoom())).toBe(true);
    expect(zoomEnds).toBe(1);
  });

  it('should keep the place under the mouse', async () => {
    const before = leafletMap.containerPointToLatLng([200, 100]);
    wheel(-100);
    await vi.advanceTimersByTimeAsync(2000);
    const after = leafletMap.containerPointToLatLng([200, 100]);
    expect(after.lat).toBeCloseTo(before.lat, 1);
    expect(after.lng).toBeCloseTo(before.lng, 1);
  });

  it('should turn back when the wheel does', async () => {
    wheel(-300);
    await vi.advanceTimersByTimeAsync(50);
    wheel(100);
    await vi.advanceTimersByTimeAsync(2000);
    expect(leafletMap.getZoom()).toBeLessThanOrEqual(6);
    expect(zoomEnds).toBe(1);
  });

  it('should stop at the last zoom level', async () => {
    leafletMap.setZoom(18);
    zoomEnds = 0;
    wheel(-100);
    await vi.advanceTimersByTimeAsync(2000);
    expect(leafletMap.getZoom()).toBe(18);
    expect(zoomEnds).toBe(0);
  });

  it('should leave the map to another zoom', async () => {
    wheel(-100);
    await vi.advanceTimersByTimeAsync(50);
    leafletMap.setView([10, 10], 3, {animate: false});
    await vi.advanceTimersByTimeAsync(2000);
    expect(leafletMap.getZoom()).toBe(3);
  });
});
