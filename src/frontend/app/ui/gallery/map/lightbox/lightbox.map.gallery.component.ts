import { Component, ElementRef, OnChanges, OnDestroy, OnInit, type SimpleChanges, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import {MediaDTO} from '../../../../../../common/entities/MediaDTO';
import {Dimension} from '../../../../model/IRenderable';
import {FullScreenService} from '../../fullscreen.service';
import {IconThumbnail, Thumbnail, ThumbnailBase, ThumbnailManagerService,} from '../../thumbnailManager.service';
import {MediaIcon} from '../../MediaIcon';
import {Media} from '../../Media';
import {PageHelper} from '../../../../model/page.helper';
import {FileDTO} from '../../../../../../common/entities/FileDTO';
import {Utils} from '../../../../../../common/Utils';
import {Config} from '../../../../../../common/config/public/Config';
import {MapService} from '../map.service';
import {
  circleMarker,
  control,
  Control,
  DivIcon,
  divIcon,
  FeatureGroup,
  icon,
  latLng,
  latLngBounds,
  Map,
  MapOptions,
  Marker,
  marker,
  MarkerCluster,
  MarkerClusterGroup,
  Path,
  Point,
  polyline,
  TileLayer
} from 'leaflet';
// leaflet.markercluster adds itself to the global L object. The bundler copies the exports of
// CommonJS modules on import, so only the default import (L itself) sees what the plugin added.
import Leaflet from 'leaflet';
import 'leaflet.markercluster';
import {ThemeService} from '../../../../model/theme.service';
import {Subscription} from 'rxjs';
import {MarkerFactory} from '../MarkerFactory';
import {LongPathBender} from '../LongPathBender';
import {TrackLayer} from '../TrackLayer';
import {SmoothWheelZoom} from '../SmoothWheelZoom';
import {ionImageOutline, ionSpeedometerOutline, ionTimeOutline, ionTrailSignOutline, ionWarningOutline} from '@ng-icons/ionicons';
import {LeafletControlLayersConfig, LeafletModule} from '@bluehalo/ngx-leaflet';

import {NgIconComponent} from '@ng-icons/core';
import {formatDuration} from '../../../../pipes/DurationPipe';
import {ActivatedRoute, Params, Router} from '@angular/router';
import {QueryParams} from '../../../../../../common/QueryParams';
import {QueryService} from '../../../../model/query.service';


@Component({
  selector: 'app-gallery-map-lightbox',
  host: {
    '(window:resize)': 'onResize()',
    '(window:keydown)': 'onKeyPress($event)'
  },
  styleUrl: './lightbox.map.gallery.component.css',
  templateUrl: './lightbox.map.gallery.component.html',
  imports: [
    LeafletModule,
    NgIconComponent
]
})
export class GalleryMapLightboxComponent implements OnChanges, OnDestroy, OnInit {
  fullScreenService = inject(FullScreenService);
  private thumbnailService = inject(ThumbnailManagerService);
  mapService = inject(MapService);
  private themeService = inject(ThemeService);
  private route = inject(ActivatedRoute);
  private queryService = inject(QueryService);
  private router = inject(Router);

  readonly media = input.required<MediaDTO[]>();
  readonly gpxFiles = input.required<FileDTO[]>();
  // read only when the lightbox opens or closes, so the parent is not measured on every change detection
  readonly getParentDimension = input.required<() => Dimension>();
  public readonly lightboxDimension = signal<Dimension>({
    top: 0,
    left: 0,
    width: 0,
    height: 0,
  } as Dimension);
  public readonly mapDimension = signal<Dimension>({
    top: 0,
    left: 0,
    width: 0,
    height: 0,
  } as Dimension);
  public readonly visible = signal(false);
  public readonly controllersVisible = signal(false);
  public readonly opacity = signal(1.0);
  readonly elementRef = viewChild.required<ElementRef>('root');
  public mapOptions: MapOptions = {
    zoom: 2,
    // MarkerCluster needs it and clusters only up to this zoom https://github.com/Leaflet/Leaflet.markercluster/issues/611
    maxZoom: 18, // the max zoom of the tile layers
    center: latLng(0, 0),
    scrollWheelZoom: false, // SmoothWheelZoom replaces it
  };
  // set by the constructor, which throws without them
  defLayer!: TileLayer;
  darkLayer!: TileLayer;
  mapLayerControl: Control.Layers;
  private subscription: { route: Subscription | null } = {route: null};
  private smallIconSize = new Point(
    Config.Media.Photo.iconSize * 0.75,
    Config.Media.Photo.iconSize * 0.75
  );
  private iconSize = new Point(
    Config.Media.Photo.iconSize,
    Config.Media.Photo.iconSize
  );
  private usedIconSize = this.iconSize;
  private mapLayersControlOption: LeafletControlLayersConfig & {
    overlays: {
      Photos: MarkerClusterGroup;
      [name: string]: FeatureGroup;
    };
  } = {
    baseLayers: {},
    overlays: {
      Photos: Leaflet.markerClusterGroup({
        // photos do not cover each other, pins are narrower
        maxClusterRadius: Config.Map.useImageMarkers ? Config.Media.Photo.iconSize * 0.75 : 20,
        iconCreateFunction: (cluster) => {
          if (Config.Map.useImageMarkers) {
            return this.getPhotoClusterIcon(cluster);
          }
          const childCount = cluster.getChildCount();
          let size: number;
          let c = ' marker-cluster-';
          if (childCount < 10) {
            c += 'small';
            size = 30;
          } else if (childCount < 100) {
            c += 'medium';
            size = 40;
          } else {
            c += 'large';
            size = 50;
          }

          return divIcon({
            html: '<div><span>' + childCount + '</span></div>',
            className: 'marker-cluster' + c,
            iconSize: new Point(size, size),
          });
        },
      }),
    },
  };
  // ordered list
  private pathLayersConfigOrdered: {
    name: string,
    tracks: TrackLayer,
    themes?: {
      matchers?: RegExp[],
      theme?: { color: string, dashArray: string },
      icon?: DivIcon
    }[],
  }[] = [];
  private thumbnailsOnLoad: ThumbnailBase[] = [];
  private leafletMap!: Map; // set by onMapReady(), before the map shows
  private longPathBender = new LongPathBender(Config.Map.bendLongPathsTrigger);
  private mediaOfMarker = new WeakMap<Marker, MediaDTO>();

  constructor() {
    // update map theme on dark theme
    // effect: swapping the Leaflet layer is an imperative call to a third-party library
    effect(() => {
      this.themeService.darkMode();
      untracked(this.selectBaseLayer);
    });
    this.setUpPathLayers();
    this.mapOptions.layers = [this.mapLayersControlOption.overlays.Photos, ...this.pathLayersConfigOrdered.map(pl => pl.tracks.layer)];
    for (const l of this.mapService.Layers) {
      const tl = this.mapService.createTileLayer(l, this.mapService.Attributions);
      if (l.url === this.mapService.MapLayer.url) {
        this.defLayer = tl;
      }
      if (l.url === this.mapService.DarkMapLayer.url) {
        this.darkLayer = tl;
      }
      this.mapLayersControlOption.baseLayers[l.name] = tl;
    }
    if (!this.defLayer || !this.darkLayer) {
      throw new Error('Cant find default or dark layer');
    }
    this.mapOptions.layers.push(this.themeService.darkMode() ? this.darkLayer : this.defLayer);

    this.mapLayerControl = control.layers(
      this.mapLayersControlOption.baseLayers,
      this.mapLayersControlOption.overlays,
      {position: 'bottomright'}
    );

  }

  private static getScreenWidth(): number {
    return window.innerWidth;
  }

  private static getScreenHeight(): number {
    return window.innerHeight;
  }

  setUpPathLayers() {
    Config.Map.MapPathGroupConfig.forEach((conf) => {
      let nameI18n = conf.name;
      switch (conf.name) {
        case 'Sport':
          nameI18n = $localize`Sport`;
          break;
        case 'Transportation':
          nameI18n = $localize`Transportation`;
          break;
        case 'Other paths':
          nameI18n = $localize`Other paths`;
          break;
      }
      const pl = {
        name: nameI18n,
        tracks: new TrackLayer(),
        themes: conf.matchers.map(ths => {
          return {
            matchers: ths.matchers.map(s => new RegExp(s, 'i')),
            theme: ths.theme,
            icon: MarkerFactory.getSvgIcon({
              color: ths.theme.color,
              svgItems: ths.theme.svgIcon?.items,
              viewBox: ths.theme.svgIcon?.viewBox
            })
          };
        })
      };

      this.pathLayersConfigOrdered.push(pl);

    });
    if (this.pathLayersConfigOrdered.length === 0) {
      this.pathLayersConfigOrdered.push({name: $localize`Other paths`, tracks: new TrackLayer()});
    }

    this.pathLayersConfigOrdered.forEach(pl => {
      this.mapLayersControlOption.overlays[pl.name] = pl.tracks.layer;
    });
  }

  ngOnInit(): void {
    this.subscription.route = this.route.queryParams.subscribe(
      (params: Params) => {
        if (params[QueryParams.gallery.map.show]) {
          this.show().catch(console.error);
        } else {
          this.hide();
        }
      }
    );
  }

  ngOnDestroy(): void {
    this.subscription.route?.unsubscribe();
  }

  // Side effect: redraws the Leaflet layers.
  ngOnChanges(changes: SimpleChanges): void {
    if (this.visible() === false) {
      return;
    }
    if (changes['media'] || changes['gpxFiles']) {
      this.showImages();
    }
  }


  async onResize(): Promise<void> {
    this.lightboxDimension.set({
      top: 0,
      left: 0,
      width: GalleryMapLightboxComponent.getScreenWidth(),
      height: GalleryMapLightboxComponent.getScreenHeight(),
    } as Dimension);
    this.mapDimension.set({
      top: 0,
      left: 0,
      width: GalleryMapLightboxComponent.getScreenWidth(),
      height: GalleryMapLightboxComponent.getScreenHeight(),
    } as Dimension);
    await Utils.wait(0);
    this.leafletMap.invalidateSize();
  }

  showImages(): void {
    this.clearImages();

    // make sure to enable photos layers when opening map
    if (
      this.leafletMap &&
      !this.leafletMap.hasLayer(this.mapLayersControlOption.overlays.Photos)
    ) {
      this.leafletMap.addLayer(this.mapLayersControlOption.overlays.Photos);
    }
    this.thumbnailsOnLoad = [];
    const markers: Marker[] = [];
    this.media()
      .forEach((p): void => {
        const gps = p.metadata?.positionData?.GPSData;
        // 0 is a valid coordinate (the equator, the prime meridian)
        if (typeof gps?.latitude !== 'number' || typeof gps.longitude !== 'number') {
          return;
        }
        const mkr = marker({
          lat: gps.latitude,
          lng: gps.longitude,
        }, {riseOnHover: true});
        this.mediaOfMarker.set(mkr, p);
        markers.push(mkr);
        // the popup fits on a phone too
        const popupSize = Math.min(500, GalleryMapLightboxComponent.getScreenWidth() - 50, GalleryMapLightboxComponent.getScreenHeight() - 150);
        let width = popupSize;
        let height = popupSize;
        const size = p.metadata.size;
        if (size.width > size.height) {
          height = Math.round(width * (size.height / size.width));
        } else {
          width = Math.round(height * (size.width / size.height));
        }
        const photoTh = this.thumbnailService.getLazyThumbnail(
          new Media(p, width, height)
        );
        this.thumbnailsOnLoad.push(photoTh);

        // Setting popup photo
        const setPopUpPhoto = () => {
          const photoPopup =
            `<img style="width: ${width}px; height: ${height}px" ` +
            `class="clickable" ` +
            `src="${photoTh.Src}" alt="preview">`;
          if (!mkr.getPopup()) {
            mkr.bindPopup(photoPopup, {minWidth: width, maxWidth: width, className: 'photo-popup'});
          } else {
            mkr.setPopupContent(photoPopup);
          }
          mkr.on('popupopen', () => {
            const popup = mkr.getPopup();
            const container = popup?.getElement();
            if (container) {
              const img = container.querySelector('img');
              if (img) {
                img.onclick = () => {
                  this.router.navigate([], this.queryService.getLightboxLink(p, false)).catch(console.error);
                };
              }
            }
          });
        };

        if (photoTh.Available) {
          setPopUpPhoto();
        } else {
          const noPhotoPopup = `<div class="lightbox-map-gallery-component-preview-loading"
                                 style="width: ${width}px; height: ${height}px">
                  ${photoTh.Error ? ionWarningOutline : ionImageOutline}
                  </div>`;

          mkr.bindPopup(noPhotoPopup, {minWidth: width, maxWidth: width, className: 'photo-popup'});
          mkr.on('popupopen', () => {
            photoTh.load();
            photoTh.CurrentlyWaiting = true;
          });
          photoTh.OnLoad = setPopUpPhoto;
        }

        mkr.setIcon(MarkerFactory.defIcon);
        // Setting photo icon
        if (Config.Map.useImageMarkers === true) {
          mkr.on('add', () => {
            mkr.off('add');
            const iconTh = this.thumbnailService.getIcon(new MediaIcon(p));
            this.thumbnailsOnLoad.push(iconTh);
            iconTh.Visible = true;
            const setIcon = () => {
              mkr.setIcon(
                icon({
                  iconUrl: iconTh.Src ?? '', // set once the thumbnail loaded
                  iconSize: this.usedIconSize, // size of the icon
                  className: 'photo-icon',
                })
              );
              mkr.options.alt = p.name;
              mkr.on('mouseover', () => {
                mkr.getIcon().options.iconSize = [
                  this.usedIconSize.x * 1.5,
                  this.usedIconSize.y * 1.5,
                ];
                mkr.setIcon(mkr.getIcon());
              });
              mkr.on('mouseout', () => {
                mkr.getIcon().options.iconSize = this.usedIconSize;
                mkr.setIcon(mkr.getIcon());
              });
            };
            if (iconTh.Available === true) {
              setIcon();
            } else {
              iconTh.OnLoad = setIcon;
            }
          });
        }
      });
    // all at once: adding them one by one updates the clusters every time
    this.mapLayersControlOption.overlays.Photos.addLayers(markers);
    if (this.gpxFiles()) {
      this.loadGPXFiles().catch(console.error);
    }
  }

  public loadPreview(mp: MapPhoto): void {
    mp.preview.thumbnail.load();
    mp.preview.thumbnail.CurrentlyWaiting = true;
  }

  clearMap() {
    this.clearImages();
    this.clearPath();
  }

  clearImages(): void {
    this.thumbnailsOnLoad.forEach((th): void => {
      th.destroy();
    });
    this.thumbnailsOnLoad = [];

    this.mapLayersControlOption.overlays.Photos.clearLayers();
  }

  clearPath(): void {
    this.pathLayersConfigOrdered.forEach(p => {
      p.tracks.clear();
      this.mapLayerControl.removeLayer(p.tracks.layer);
    });
    this.longPathBender = new LongPathBender(Config.Map.bendLongPathsTrigger);
  }

  onKeyPress(event: KeyboardEvent): void {
    if (this.visible() !== true) {
      return;
    }
    switch (event.key) {
      case 'f':
      case 'F':
        if (this.fullScreenService.isFullScreenEnabled()) {
          this.fullScreenService.exitFullScreen();
        } else {
          this.fullScreenService.showFullScreen(this.elementRef().nativeElement);
        }
        break;
      case 'Escape':
        this.close();
        break;
    }
  }

  onMapReady(map: Map): void {
    this.leafletMap = map;
    // no limit: leaflet then uses the max zoom of the layers (its typing does not allow undefined)
    this.leafletMap.setMaxZoom(undefined as unknown as number);
    new SmoothWheelZoom(this.leafletMap).enable();
    this.leafletMap.zoomControl.setPosition('bottomright');
    this.mapLayerControl.addTo(this.leafletMap);
    this.leafletMap.on('moveend', () => this.showVisibleTracks()); // also after a zoom
  }

  onLeafletZoom(): void {
    if (Config.Map.useImageMarkers === false) {
      return;
    }
    if (
      (this.leafletMap.getZoom() < 15 &&
        this.usedIconSize === this.smallIconSize) ||
      (this.leafletMap.getZoom() >= 15 && this.usedIconSize === this.iconSize)
    ) {
      // all set no change needed
      return;
    }
    this.usedIconSize =
      this.leafletMap.getZoom() < 15 ? this.smallIconSize : this.iconSize;
    (
      this.mapLayersControlOption.overlays.Photos.getLayers() as Marker[]
    ).forEach((mkr) => {
      // if alt is not present icon is not yet set, so do not change the size
      if (!mkr.options.alt) {
        return;
      }
      mkr.getIcon().options.iconSize = this.usedIconSize;
      mkr.setIcon(mkr.getIcon());
    });
  }

  public close() {
    this.router
      .navigate([], {queryParams: this.queryService.getParams()})
      .catch(console.error);

  }

  private async show(): Promise<void> {
    if (this.visible() === true) {
      return;
    }
    this.clearMap();
    this.visible.set(true);
    this.opacity.set(1.0);
    const from = Utils.clone(this.getParentDimension()());
    from.top -= PageHelper.ScrollY;
    this.lightboxDimension.set(from);
    this.mapDimension.set({
      top: 0,
      left: 0,
      width: GalleryMapLightboxComponent.getScreenWidth(),
      height: GalleryMapLightboxComponent.getScreenHeight(),
    } as Dimension);
    this.showImages();
    //  this.centerMap();
    PageHelper.hideScrollY('map-lightbox');
    await Utils.wait(0);
    this.lightboxDimension.set({
      top: 0,
      left: 0,
      width: GalleryMapLightboxComponent.getScreenWidth(),
      height: GalleryMapLightboxComponent.getScreenHeight(),
    } as Dimension);
    await Utils.wait(350);
    this.leafletMap.invalidateSize();
    this.centerMap();
    this.controllersVisible.set(true);
  }

  private hide(): void {
    if (this.visible() === false) {
      this.clearMap();
      return;
    }
    this.fullScreenService.exitFullScreen();
    this.controllersVisible.set(false);
    const to = this.getParentDimension()();

    // if target image out of screen -> scroll to there
    if (
      PageHelper.ScrollY > to?.top ||
      PageHelper.ScrollY + GalleryMapLightboxComponent.getScreenHeight() <
      to?.top
    ) {
      PageHelper.ScrollY = to?.top;
    }

    const lightboxTo = Utils.clone(this.getParentDimension()());
    lightboxTo.top -= PageHelper.ScrollY;
    this.lightboxDimension.set(lightboxTo);
    PageHelper.showScrollY('map-lightbox');
    this.opacity.set(0.0);
    setTimeout((): void => {
      this.visible.set(false);
      this.clearMap();
      this.leafletMap.setZoom(2);
    }, 500);
  }

  private selectBaseLayer = () => {
    if (!this.leafletMap) {
      return;
    }
    if (this.leafletMap.hasLayer(this.defLayer) && this.themeService.darkMode()) {
      this.leafletMap.removeLayer(this.defLayer);
      this.leafletMap.addLayer(this.darkLayer);
    }
    if (this.leafletMap.hasLayer(this.darkLayer) && !this.themeService.darkMode()) {
      this.leafletMap.removeLayer(this.darkLayer);
      this.leafletMap.addLayer(this.defLayer);
    }
  };

  private centerMap(): void {
    const bounds = latLngBounds([]);
    for (const b of [this.mapLayersControlOption.overlays.Photos, ...this.pathLayersConfigOrdered.map(pl => pl.tracks)].map(l => l.getBounds())) {
      if (b.isValid()) {
        bounds.extend(b);
      }
    }
    if (!bounds.isValid()) {
      return;
    }
    // a path that crosses the 180th meridian is drawn at both sides of the map, also outside of it
    this.leafletMap.fitBounds(latLngBounds(
      [bounds.getSouth(), Math.max(bounds.getWest(), -180)],
      [bounds.getNorth(), Math.min(bounds.getEast(), 180)]
    ), {padding: [30, 30]});
  }

  /**
   * A photo of the cluster with the number of photos on it
   */
  private getPhotoClusterIcon(cluster: MarkerCluster): DivIcon {
    const html = document.createElement('div');
    const count = document.createElement('span');
    count.className = 'map-cluster-count';
    count.textContent = cluster.getChildCount().toString();
    const photo = this.mediaOfMarker.get(cluster.getAllChildMarkers()[0]);
    if (photo) {
      const img = document.createElement('img');
      img.alt = '';
      const iconTh = this.thumbnailService.getIcon(new MediaIcon(photo));
      this.thumbnailsOnLoad.push(iconTh);
      const setSrc = (): void => {
        img.src = iconTh.Src ?? ''; // set once the thumbnail loaded
        html.prepend(img);
      };
      if (iconTh.Available) {
        setSrc();
      } else {
        iconTh.OnLoad = setSrc;
      }
    }
    html.append(count);
    return divIcon({html, className: 'marker-cluster photo-cluster', iconSize: this.usedIconSize});
  }


  /**
   * The name, author, description and stats of a GPX track.
   * The texts come from the file (not trusted), so they are only set as text (GHSA-mm2c-wvwj-2g5g)
   */
  private getGpxPopup(fileName: string, gpx: Awaited<ReturnType<MapService['getMapCoordinates']>>): HTMLElement {
    const popup = document.createElement('div');
    const addLine = (text: string): void => {
      if (popup.childNodes.length > 0) {
        popup.append(document.createElement('br'));
      }
      popup.append(text);
    };
    addLine(`${fileName}: ${gpx.name}`);
    if (gpx.author) {
      addLine('Author: ' + gpx.author);
    }
    if (gpx.description) {
      addLine('Description: ' + gpx.description);
    }

    const stats: { title: string, icon: string, text: string }[] = [];
    const {distance = 0, duration = 0, averageSpeed = 0} = gpx.stats ?? {};
    if (distance > 0) {
      stats.push({title: 'Distance', icon: ionTrailSignOutline, text: this.formatDistance(distance)});
    }
    if (duration > 0) {
      stats.push({title: 'Duration', icon: ionTimeOutline, text: formatDuration(duration * 1000)}); // it takes ms
    }
    if (averageSpeed > 0) {
      stats.push({title: 'Average Speed', icon: ionSpeedometerOutline, text: averageSpeed.toFixed(1) + ' km/h'});
    }
    if (stats.length > 0) {
      const row = document.createElement('div');
      row.style.cssText = 'margin-top: 8px; display: flex; gap: 12px; align-items: center;';
      for (const stat of stats) {
        const span = document.createElement('span');
        span.title = stat.title;
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 512 512');
        svg.setAttribute('style', 'width: 16px; height: 16px; vertical-align: middle;');
        svg.innerHTML = stat.icon; // a static icon of the app
        span.append(svg, ' ' + stat.text);
        row.append(span);
      }
      popup.append(row);
    }
    return popup;
  }

  private async loadGPXFiles(): Promise<void> {
    this.clearPath();
    const gpxFiles = this.gpxFiles();
    if (gpxFiles.length === 0) {
      this.pathLayersConfigOrdered.forEach(p => {
        // remove from controls
        this.mapLayerControl.removeLayer(p.tracks.layer);
        // remove from map
        if (this.leafletMap) {
          this.leafletMap.removeLayer(p.tracks.layer);
        }
      });
      return;
    }

    const loadAFile = async (file: FileDTO) => {
      const parsedGPX = await this.mapService.getMapCoordinates(file);

      let pathLayer: { tracks: TrackLayer, icon: DivIcon, theme?: { color?: string, dashArray?: string } } | undefined;
      for (const pl of this.pathLayersConfigOrdered) {
        pathLayer = {tracks: pl.tracks, icon: MarkerFactory.defIcon};
        if (!pl.themes || pl.themes.length === 0) {
          break;
        }
        const th = pl.themes.find((th) => {
          return !th.matchers || th.matchers.length == 0 || // null/empty matchers match everything
            (parsedGPX.name &&
              th.matchers.findIndex(m => m.test(parsedGPX.name)) !== -1);
        });
        if (th) {
          pathLayer.theme = th.theme;
          pathLayer.icon = th.icon || pathLayer.icon;
          break;
        }
      }
      if (!pathLayer) {
        pathLayer = {tracks: this.pathLayersConfigOrdered[0].tracks, icon: MarkerFactory.defIcon};
      }

      if (parsedGPX.path.length !== 0 && parsedGPX.path[0].length !== 0) {
        // Create the start marker
        const startMarker = marker(parsedGPX.path[0][0]);
        startMarker.setIcon(pathLayer.icon);
        pathLayer.tracks.addPin(startMarker);

        // a new element for each popup: the GPX file is not trusted, its texts never become html
        const popup = (): HTMLElement => this.getGpxPopup(file.name, parsedGPX);
        startMarker.bindPopup(popup);

        const lines: Path[] = [];
        //add arch for long paths
        parsedGPX.path.flatMap(p => this.longPathBender.bend(p)).forEach(p => {
          // light edge, so the line is visible on any map; also makes it easier to hit
          const pathEdge = polyline(p, {className: 'gpx-line-edge'});
          const pathLine = polyline(p, {
            interactive: true,
            className: 'gpx-line',
            color: pathLayer?.theme?.color,
            dashArray: pathLayer?.theme?.dashArray
          });

          for (const line of [pathEdge, pathLine]) {
            // Add hover effect
            line.on('mouseover', () => {
              pathLayer.tracks.getVisiblePin(startMarker)?.classList.add('gpx-marker-highlighted');
            });

            line.on('mouseout', () => {
              pathLayer.tracks.getVisiblePin(startMarker)?.classList.remove('gpx-marker-highlighted');
            });

            // at the click: the pin can be off the screen or in a cluster
            line.bindPopup(popup);
            lines.push(line);
          }
        });

        // a dot where the track ends
        const end = parsedGPX.path.flat().at(-1);
        if (end) {
          lines.push(circleMarker(end, {
            radius: 5,
            className: 'gpx-end',
            color: pathLayer.theme?.color,
            fillOpacity: 1,
            interactive: false
          }));
        }
        pathLayer.tracks.addTrack(lines, this.leafletMap);
      }

      parsedGPX.markers.forEach((mc) => {
        const mkr = marker(mc);
        mkr.setIcon(pathLayer.icon);
        pathLayer.tracks.addPin(mkr);
        mkr.bindPopup($localize`Latitude` + ': ' + mc.lat + ', ' + $localize`longitude` + ': ' + mc.lng);
      });
    };

    await Promise.all(gpxFiles.map(f => loadAFile(f)));

    // Add layer to the map
    this.showVisibleTracks();
    this.pathLayersConfigOrdered.filter(pl => !pl.tracks.Empty).forEach((pl) => {
      this.mapLayerControl.addOverlay(
        pl.tracks.layer,
        pl.name
      );
      if (
        this.leafletMap &&
        !this.leafletMap.hasLayer(pl.tracks.layer)
      ) {
        this.leafletMap.addLayer(pl.tracks.layer);
      }
    });
    // center map on paths if no photos to center map on
    if (!this.media()?.length) {
      this.centerMap();
    }
  }


  private showVisibleTracks(): void {
    if (this.leafletMap) {
      this.pathLayersConfigOrdered.forEach(pl => pl.tracks.showVisibleTracks(this.leafletMap));
    }
  }

  private formatDistance(meters: number): string {
    if (meters >= 1000) {
      return `${(meters / 1000).toFixed(1)} km`;
    }
    return `${Math.round(meters)} m`;
  }
}

export interface MapPhoto {
  name: string;
  lat: number;
  lng: number;
  iconUrl?: string;
  iconThumbnail: IconThumbnail;
  preview: {
    width: number;
    height: number;
    thumbnail: Thumbnail;
  };
}
