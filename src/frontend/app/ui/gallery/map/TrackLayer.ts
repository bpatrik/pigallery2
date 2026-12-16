import {DivIcon, divIcon, FeatureGroup, featureGroup, LatLngBounds, latLngBounds, Map, Marker, MarkerClusterGroup, Path, Polyline} from 'leaflet';
// the plugin is only on the default import, see GalleryMapLightboxComponent
import Leaflet from 'leaflet';
import 'leaflet.markercluster';

interface Track {
  bounds: LatLngBounds;
  lines: Path[];
}

/**
 * The pins and lines of a group of GPX tracks on the map.
 * A gallery can have thousands of tracks, and every pin and line on the map slows down the zoom. So nearby pins are clustered,
 * and only those lines are on the map that are visible.
 */
export class TrackLayer {
  // a smaller track is hidden by its pin
  private static readonly MIN_TRACK_SIZE = 10; // px

  private readonly pins: MarkerClusterGroup = Leaflet.markerClusterGroup({
    maxClusterRadius: 50,
    showCoverageOnHover: false,
    iconCreateFunction: (cluster) => {
      // pin of one of the tracks with the number of pins on it
      const {html, className, ...options} = (cluster.getAllChildMarkers()[0].getIcon() as DivIcon).options;
      return divIcon({
        ...options,
        html: `${html}<span class="map-cluster-count">${cluster.getChildCount()}</span>`,
        className: `${className} track-cluster`
      });
    }
  });
  private readonly lines = featureGroup();
  private tracks: Track[] = [];
  // what the map shows and the user can turn on and off
  public readonly layer: FeatureGroup = featureGroup([this.lines, this.pins]);

  public get Empty(): boolean {
    return this.tracks.length === 0 && this.pins.getLayers().length === 0;
  }

  public addPin(pin: Marker): void {
    this.pins.addLayer(pin);
  }

  /**
   * Without a map, the lines show up with the next showVisibleTracks()
   */
  public addTrack(lines: Path[], map?: Map): void {
    const bounds = latLngBounds([]);
    lines.filter(l => l instanceof Polyline).forEach(l => bounds.extend(l.getBounds()));
    const track = {bounds, lines};
    this.tracks.push(track);
    if (map) {
      this.showIfVisible(track, map, TrackLayer.getView(map));
    }
  }

  public clear(): void {
    this.pins.clearLayers();
    this.lines.clearLayers();
    this.tracks = [];
  }

  /**
   * Bounds of all tracks, also of those that are not on the map now
   */
  public getBounds(): LatLngBounds {
    const bounds = latLngBounds([]);
    const pins = this.pins.getBounds();
    if (pins.isValid()) {
      bounds.extend(pins);
    }
    this.tracks.forEach(t => bounds.extend(t.bounds));
    return bounds;
  }

  /**
   * The pin, or the cluster that has it at this zoom level
   */
  public getVisiblePin(pin: Marker): HTMLElement | undefined {
    return this.pins.getVisibleParent(pin)?.getElement();
  }

  /**
   * Call it when the map moved or the tracks changed
   */
  public showVisibleTracks(map: Map): void {
    const view = TrackLayer.getView(map);
    this.tracks.forEach(t => this.showIfVisible(t, map, view));
  }

  private showIfVisible(track: Track, map: Map, view: LatLngBounds): void {
    const visible = view.intersects(track.bounds) && TrackLayer.getSize(map, track.bounds) >= TrackLayer.MIN_TRACK_SIZE;
    if (visible !== this.lines.hasLayer(track.lines[0])) {
      track.lines.forEach(l => visible ? this.lines.addLayer(l) : this.lines.removeLayer(l));
    }
  }

  private static getView(map: Map): LatLngBounds {
    return map.getBounds().pad(0.1);
  }

  private static getSize(map: Map, bounds: LatLngBounds): number {
    const size = map.project(bounds.getSouthEast()).subtract(map.project(bounds.getNorthWest()));
    return Math.max(size.x, size.y);
  }
}
