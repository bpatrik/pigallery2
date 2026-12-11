import { Component, computed, inject, output, input } from '@angular/core';
import {CameraMetadata, PhotoDTO, PhotoMetadata, PositionMetaData,} from '../../../../../../common/entities/PhotoDTO';
import {Config} from '../../../../../../common/config/public/Config';
import {MediaDTO, MediaDTOUtils,} from '../../../../../../common/entities/MediaDTO';
import {VideoDTO, VideoMetadata,} from '../../../../../../common/entities/VideoDTO';
import {Utils} from '../../../../../../common/Utils';
import {QueryService} from '../../../../model/query.service';
import {MapService} from '../../map/map.service';
import {MarkerFactory} from '../../map/MarkerFactory';
import {
  type DistanceSearch,
  type DateSearch,
  SearchQueryTypes
} from '../../../../../../common/entities/SearchQueryDTO';
import {AuthenticationService} from '../../../../model/network/authentication.service';
import {LatLng, latLng, LatLngLiteral, MapOptions, marker, Marker, TileLayer, tileLayer} from 'leaflet';
import {ThemeService} from '../../../../model/theme.service';
import {ContentLoaderService} from '../../contentLoader.service';
import { DatePipe } from '@angular/common';
import {NgIconComponent} from '@ng-icons/core';
import {RouterLink} from '@angular/router';
import {LeafletModule} from '@bluehalo/ngx-leaflet';
import {DurationPipe} from '../../../../pipes/DurationPipe';
import {FileSizePipe} from '../../../../pipes/FileSizePipe';
import {SearchQueryUtils} from '../../../../../../common/SearchQueryUtils';
import {ExtensionService} from '../../../extension/extension.service';
import type {ClientExtensionAction} from '../../../extension/extension.service';
import {ExtensionActionHelper, ExtensionActionRow} from '../../../extension/extension-action.helper';
import {ActionIconComponent} from '../../../extension/action-icon/action-icon.component';

/**
 * The rows of the info panel, in the order they are shown. Each shows only if the media has its data,
 * except `file` and `map` (the space of the map, also without one).
 */
export const INFO_PANEL_ROWS = ['title', 'folder', 'file', 'livePhoto', 'date', 'video', 'camera', 'rating', 'keywords', 'location', 'map'] as const;
export type InfoPanelRow = typeof INFO_PANEL_ROWS[number];

@Component({
  selector: 'app-info-panel',
  styleUrl: './info-panel.lightbox.gallery.component.css',
  templateUrl: './info-panel.lightbox.gallery.component.html',
  imports: [
    NgIconComponent,
    RouterLink,
    LeafletModule,
    DatePipe,
    DurationPipe,
    FileSizePipe,
    ActionIconComponent
]
})
export class InfoPanelLightboxComponent {
  queryService = inject(QueryService);
  contentLoaderService = inject(ContentLoaderService);
  mapService = inject(MapService);
  private authService = inject(AuthenticationService);
  private themeService = inject(ThemeService);
  private extensionService = inject(ExtensionService);

  readonly media = input.required<MediaDTO>();
  readonly closed = output();
  /** A click on the button of an extension's action. */
  readonly extensionAction = output<ClientExtensionAction>();
  // the actions of extensions for the media
  readonly extensionActions = computed((): ExtensionActionRow[] =>
    ExtensionActionHelper.rows('infoPanel', this.extensionService.infoPanelActions(), this.media(), this.authService.user()?.role));

  public readonly mapEnabled: boolean;
  public readonly searchEnabled: boolean;
  public readonly SearchQueryTypes: typeof SearchQueryTypes = SearchQueryTypes;

  public baseLayer: TileLayer;
  public readonly mapOptions: MapOptions;
  // leafletOptions is only read when the map is created, so the view follows the media through leafletCenter (and leafletZoom for the first view)
  public readonly mapCenter = computed((): LatLng | null => {
    const gps = this.gps();
    return gps ? latLng(gps.latitude, gps.longitude) : null;
  });
  public readonly markerLayer = computed((): Marker[] => {
    const gps = this.gps();
    if (!gps) {
      return [];
    }
    return [
      marker({
        lat: gps.latitude,
        lng: gps.longitude,
      } as LatLngLiteral, {icon: MarkerFactory.defIcon}),
    ];
  });

  constructor() {
    this.mapEnabled = Config.Map.enabled;
    this.searchEnabled = this.authService.canSearch();
    if (this.themeService.darkMode()) {
      this.baseLayer = tileLayer(this.mapService.DarkMapLayer.url, {
        attribution: this.mapService.ShortAttributions,
      });
    } else {
      this.baseLayer = tileLayer(this.mapService.MapLayer.url, {
        attribution: this.mapService.ShortAttributions,
      });
    }
    this.mapOptions = {layers: [this.baseLayer], zoomControl: false};
  }

  public readonly directoryPath = computed((): string => Utils.concatUrls(
    this.media().directory.path,
    this.media().directory.name
  ));

  public readonly directoryPathStr = computed((): string => {
    const p = this.directoryPath();
    if (p === '.') {
      return $localize`Home`;
    }
    if (p.length > 25) {
      return '...' + p.slice(-22);
    }
    return p;
  });

  public readonly videoData = computed((): VideoMetadata | null => {
    if (typeof (this.media() as VideoDTO).metadata.bitRate === 'undefined') {
      return null;
    }
    return (this.media() as VideoDTO).metadata;
  });

  // the video data, only if there is a duration or bit rate to show
  public readonly videoInfo = computed((): VideoMetadata | null => {
    const video = this.videoData();
    return video && (video.duration || video.bitRate) ? video : null;
  });

  public readonly rating = computed((): number | undefined => (this.media() as PhotoDTO).metadata.rating);
  // the filled and the empty stars of the rating
  public readonly ratingStars = computed((): { filled: undefined[], empty: undefined[] } => ({
    filled: new Array(this.rating() ?? 0),
    empty: new Array(5 - (this.rating() ?? 0))
  }));

  public readonly positionData = computed((): PositionMetaData | undefined => (this.media() as PhotoDTO).metadata.positionData);

  public readonly cameraData = computed((): CameraMetadata | undefined => (this.media() as PhotoDTO).metadata.cameraData);

  public readonly exposure = computed((): string | number => {
    const f = this.cameraData()?.exposure ?? NaN; // shown only with an exposure
    if (f > 1) {
      return f;
    }
    return '1/' + Math.round(1 / f);
  });

  // the faces and keywords of the media with their search links, null if it has none
  public readonly keywords = computed((): { value: string; type: SearchQueryTypes; link: string }[] | null => {
    const metadata = this.media().metadata as PhotoMetadata;
    if (
      !(metadata.keywords && metadata.keywords.length > 0) &&
      !(metadata.faces && metadata.faces.length > 0)
    ) {
      return null;
    }
    let keywords: { value: string; type: SearchQueryTypes }[] = [];
    if (Config.Faces.enabled) {
      const names: string[] = (metadata.faces || []).map(
        (f): string => f.name
      );
      keywords = names
        .filter((name, index): boolean => names.indexOf(name) === index)
        .map((n): { type: SearchQueryTypes; value: string } => ({
          value: n,
          type: SearchQueryTypes.person,
        }));
    }
    return keywords.concat(
      (metadata.keywords || []).map(
        (k): { type: SearchQueryTypes; value: string } => ({
          value: k,
          type: SearchQueryTypes.keyword,
        })
      )
    ).map(k => ({...k, link: SearchQueryUtils.urlifyExactMatch(k.type, k.value)}));
  });

  public readonly isPhoto = computed((): boolean => {
    const media = this.media();
    return !!media && MediaDTOUtils.isPhoto(media);
  });

  public readonly isLivePhoto = computed((): boolean => !!this.media()?.liveVideoPath);

  public readonly mpx = computed((): string => (
    (this.media().metadata.size.width * this.media().metadata.size.height) /
    1000000
  ).toFixed(2));

  public readonly isThisYear = computed((): boolean => MediaDTOUtils.createdThisYear(this.media()));

  public readonly positionParts = computed((): string[] => {
    const positionData = this.positionData();
    if (!positionData) {
      return [];
    }
    return [
      positionData.city,
      positionData.state,
      positionData.country
    ].filter((text): text is string => !!text);
  });

  // the position parts with their search links
  public readonly positionLinks = computed((): { text: string; link: string }[] => this.positionParts().map(text => ({
    text,
    link: SearchQueryUtils.urlifyExactMatch(SearchQueryTypes.position, text)
  })));

  public readonly hasTextPositionData = computed((): boolean => this.positionParts().length > 0);

  // the GPS coordinates, null if the media has none
  public readonly gps = computed((): { latitude: number, longitude: number } | null => {
    const gpsData = (this.media() as PhotoDTO).metadata.positionData?.GPSData;
    return gpsData?.latitude && gpsData?.longitude ? {latitude: gpsData.latitude, longitude: gpsData.longitude} : null;
  });

  public readonly hasGPS = computed((): boolean => !!this.gps());

  //Filter removes empty elements, join concats the values separated by ', '
  public readonly positionText = computed((): string => this.positionParts().join(', ').trim());

  // the GPS coordinates as shown, only set if the media has GPS data
  public readonly gpsText = computed((): { latitude: string, longitude: string } | null => {
    const gps = this.gps();
    if (!gps) {
      return null;
    }
    return {
      latitude: gps.latitude.toFixed(6),
      longitude: gps.longitude.toFixed(6)
    };
  });

  public readonly distanceSearchQuery = computed((): string | null => {
    const gps = this.gps();
    if (!gps) {
      return null;
    }
    return SearchQueryUtils.urlify({
      type: SearchQueryTypes.distance,
      from: {
        GPSData: {
          latitude: gps.latitude,
          longitude: gps.longitude
        }
      },
      distance: 1 // 1km radius
    } as DistanceSearch);
  });

  public readonly dateSearchQuery = computed((): string => {
    // Search for photos taken on the same date (within 24 hours)
    const creationDate = new Date(this.media().metadata.creationDate);
    const startOfDay = new Date(creationDate);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(creationDate);
    endOfDay.setHours(23, 59, 59, 999);

    return SearchQueryUtils.urlify({
      type: SearchQueryTypes.date,
      min: startOfDay.getTime(),
      max: endOfDay.getTime()
    } as DateSearch);
  });

  // the rows that the media has data for, in their order
  public readonly rows = computed((): InfoPanelRow[] => {
    const metadata = this.media().metadata;
    const shown: Record<InfoPanelRow, boolean> = {
      title: !!(metadata.caption || metadata.title),
      folder: this.contentLoaderService.isSearchResult(),
      file: true,
      livePhoto: this.isLivePhoto(),
      date: !!metadata.creationDate,
      video: !!this.videoInfo(),
      camera: !!this.cameraData(),
      rating: !!this.rating(),
      keywords: !!this.keywords(),
      location: this.hasTextPositionData() || this.hasGPS(),
      map: true
    };
    return INFO_PANEL_ROWS.filter(row => shown[row]);
  });

  close(): void {
    this.closed.emit();
  }

}
