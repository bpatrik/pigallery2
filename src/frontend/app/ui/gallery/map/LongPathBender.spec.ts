import {CRS, LatLngLiteral} from 'leaflet';
import {LongPathBender} from './LongPathBender';

describe('LongPathBender', () => {
  const zurich = {lat: 47.46, lng: 8.56};
  const sanFrancisco = {lat: 37.62, lng: -122.38};
  const tokyo = {lat: 35.55, lng: 139.78};
  const capeTown = {lat: -33.97, lng: 18.6};
  const sydney = {lat: -33.95, lng: 151.18};

  let bender: LongPathBender;
  beforeEach(() => {
    bender = new LongPathBender(0.5);
  });

  // how far the middle of the line is from the straight line, relative to the distance of the ends; on the screen
  const height = (line: LatLngLiteral[]): number => {
    const [s, m, e] = [line[0], line[(line.length - 1) / 2], line[line.length - 1]].map(p => CRS.EPSG3857.project(p));
    return m.distanceTo(s.add(e).divideBy(2)) / s.distanceTo(e);
  };

  it('should not change a path without long jumps', () => {
    const path = [{lat: 47, lng: 19}, {lat: 47.1, lng: 19.1}, {lat: 47.2, lng: 19.3}];
    expect(bender.bend(path)).toEqual([path]);
  });

  it('should handle a path of a single or no point', () => {
    expect(bender.bend([zurich])).toEqual([[zurich]]);
    expect(bender.bend([])).toEqual([[]]);
  });

  it('should bend a long jump to a symmetric arc and leave the path untouched', () => {
    const path = [zurich, sanFrancisco];
    const lines = bender.bend(path);
    expect(lines.length).toBe(1);
    const line = lines[0];
    expect(line[0]).toEqual(zurich);
    expect(line[line.length - 1]).toEqual(sanFrancisco);
    expect(height(line)).toBeCloseTo(0.15);

    const xy = line.map(p => CRS.EPSG3857.project(p));
    expect(xy[0].distanceTo(xy[10])).toBeCloseTo(xy[xy.length - 1].distanceTo(xy[xy.length - 11]), 0);
    expect(path).toEqual([zurich, sanFrancisco]);
  });

  it('should bend north-south jumps too', () => {
    expect(height(bender.bend([zurich, capeTown])[0])).toBeCloseTo(0.15);
    expect(height(bender.bend([{lat: 50, lng: 10}, {lat: 40, lng: 10}])[0])).toBeCloseTo(0.15);
  });

  it('should bend towards the closer pole', () => {
    const north = bender.bend([zurich, sanFrancisco])[0];
    expect(Math.max(...north.map(p => p.lat))).toBeGreaterThan(zurich.lat);
    const south = bender.bend([capeTown, sydney])[0];
    expect(Math.min(...south.map(p => p.lat))).toBeLessThan(capeTown.lat);
  });

  it('should fan out the arcs between the same places, also of the way back', () => {
    const heights = [[zurich, sanFrancisco], [sanFrancisco, zurich], [zurich, sanFrancisco]].map(p => height(bender.bend(p)[0]));
    expect(heights[0]).toBeCloseTo(0.15);
    expect(heights[1]).toBeCloseTo(0.2);
    expect(heights[2]).toBeCloseTo(0.1);
  });

  it('should cross the Pacific on the short way, with a line at both sides of the map', () => {
    const lines = bender.bend([sanFrancisco, tokyo]);
    expect(lines.length).toBe(2);
    for (const line of lines) {
      expect(Math.abs(line[0].lng - line[line.length - 1].lng)).toBeCloseTo(360 - 262.16);
    }
    // each end reaches its place on the map
    expect(lines[0][0]).toEqual(sanFrancisco);
    const end = lines[1][lines[1].length - 1];
    expect(end.lat).toBeCloseTo(tokyo.lat);
    expect(end.lng).toBeCloseTo(tokyo.lng);
  });

  it('should not draw a recorded track that crosses the 180th meridian around the world', () => {
    const lines = bender.bend([{lat: -17, lng: 179.9}, {lat: -17, lng: -179.9}]);
    expect(lines.map(l => l.length)).toEqual([2, 2]);
    expect(lines[0][1].lng).toBeCloseTo(180.1);
    expect(lines[1][0].lng).toBeCloseTo(-180.1);
  });
});
