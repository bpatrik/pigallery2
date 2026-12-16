import {TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {ActivatedRoute, Router} from '@angular/router';
import {LatLngLiteral, Marker, MarkerClusterGroup} from 'leaflet';
import {EMPTY} from 'rxjs';
import {GalleryMapLightboxComponent} from './lightbox.map.gallery.component';
import {NetworkService} from '../../../../model/network/network.service';
import {QueryService} from '../../../../model/query.service';
import {ThemeService} from '../../../../model/theme.service';
import {FullScreenService} from '../../fullscreen.service';
import {ThumbnailManagerService} from '../../thumbnailManager.service';
import {PhotoDTO} from '../../../../../../common/entities/PhotoDTO';

const photo = (name: string, gps?: { latitude?: number, longitude?: number }): PhotoDTO => ({
  name,
  directory: {path: './', name: 'Vacation'},
  metadata: {
    size: {width: 400, height: 300},
    creationDate: 0,
    positionData: {GPSData: gps}
  }
} as unknown as PhotoDTO);

// CUJ 10: the big map shows a marker for every photo with GPS
describe('GalleryMapLightboxComponent - markers', () => {

  const markersOf = (photos: PhotoDTO[]): LatLngLiteral[] => {
    TestBed.configureTestingModule({
      providers: [
        {provide: NetworkService, useValue: {}},
        {provide: QueryService, useValue: {}},
        {provide: Router, useValue: {}},
        {provide: ActivatedRoute, useValue: {queryParams: EMPTY}},
        {provide: FullScreenService, useValue: {}},
        {provide: ThemeService, useValue: {darkMode: signal(false)}},
        {provide: ThumbnailManagerService, useValue: {getLazyThumbnail: () => ({Available: false, destroy: vi.fn()})}},
      ]
    });
    // only the markers are tested here: no leaflet map (jsdom has no layout)
    TestBed.overrideComponent(GalleryMapLightboxComponent, {set: {template: '', imports: []}});
    const fixture = TestBed.createComponent(GalleryMapLightboxComponent);
    fixture.componentRef.setInput('photos', photos);
    fixture.componentRef.setInput('gpxFiles', []);
    fixture.componentInstance.showImages();
    const layers = fixture.componentInstance['mapLayersControlOption'].overlays.Photos as MarkerClusterGroup;
    return (layers.getLayers() as Marker[]).map(m => ({lat: m.getLatLng().lat, lng: m.getLatLng().lng}))
      .sort((a, b) => b.lat - a.lat); // the cluster plugin has its own order
  };

  it('should have a marker for each photo with GPS, none for the others', () => {
    expect(markersOf([
      photo('Budapest.jpg', {latitude: 47.4979, longitude: 19.0402}),
      photo('no gps.jpg'),
      photo('half gps.jpg', {latitude: 47.4979}),
    ])).toEqual([{lat: 47.4979, lng: 19.0402}]);
  });

  // #1254: a latitude or longitude of 0 (the equator, the prime meridian) is falsy, but a valid coordinate
  it('should have a marker for a photo on the prime meridian and on the equator', () => {
    expect(markersOf([
      photo('Greenwich.jpg', {latitude: 51.4779, longitude: 0}),
      photo('equator.jpg', {latitude: 0, longitude: -78.4558}),
    ])).toEqual([{lat: 51.4779, lng: 0}, {lat: 0, lng: -78.4558}]);
  });
});
