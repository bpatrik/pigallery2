import {latLngBounds, LatLngExpression, Map, map, marker, polyline} from 'leaflet';
import {TrackLayer} from './TrackLayer';

describe('TrackLayer', () => {
  let leafletMap: Map;
  let tracks: TrackLayer;

  beforeEach(() => {
    // jsdom has no layout: the map gets its size here
    const element = document.createElement('div');
    Object.defineProperty(element, 'clientWidth', {value: 1000});
    Object.defineProperty(element, 'clientHeight', {value: 800});
    leafletMap = map(element, {center: [47.5, 19], zoom: 3, maxZoom: 18, zoomAnimation: false, fadeAnimation: false});
    tracks = new TrackLayer();
    leafletMap.addLayer(tracks.layer);
  });

  afterEach(() => {
    leafletMap.remove();
  });

  const walk: LatLngExpression[] = [[47.5, 19], [47.51, 19.01]];
  const show = (center: LatLngExpression, zoom: number): void => {
    leafletMap.setView(center, zoom, {animate: false});
    tracks.showVisibleTracks(leafletMap);
  };

  it('should have a track on the map only when it is big enough to see', () => {
    const line = polyline(walk);
    tracks.addTrack([line], leafletMap);
    expect(leafletMap.hasLayer(line)).toBe(false);
    show([47.5, 19], 14);
    expect(leafletMap.hasLayer(line)).toBe(true);
    show([47.5, 19], 3);
    expect(leafletMap.hasLayer(line)).toBe(false);
  });

  it('should not have a track on the map that is off the screen', () => {
    const line = polyline(walk);
    tracks.addTrack([line], leafletMap);
    show([35, 139], 14);
    expect(leafletMap.hasLayer(line)).toBe(false);
  });

  it('should show a long flight right away', () => {
    const line = polyline([[47.5, 19], [40, -74]]);
    tracks.addTrack([line], leafletMap);
    expect(leafletMap.hasLayer(line)).toBe(true);
  });

  it('should have the bounds of all tracks, also of the hidden ones', () => {
    expect(tracks.getBounds().isValid()).toBe(false);
    expect(tracks.Empty).toBe(true);
    tracks.addTrack([polyline(walk)], leafletMap);
    tracks.addPin(marker([46, 18]));
    expect(tracks.Empty).toBe(false);
    expect(tracks.getBounds().equals(latLngBounds([[46, 18], [47.51, 19.01]]))).toBe(true);
  });

  it('should be empty after clear', () => {
    const line = polyline([[47.5, 19], [40, -74]]);
    tracks.addTrack([line], leafletMap);
    tracks.addPin(marker([46, 18]));
    tracks.clear();
    expect(tracks.Empty).toBe(true);
    expect(leafletMap.hasLayer(line)).toBe(false);
  });
});
