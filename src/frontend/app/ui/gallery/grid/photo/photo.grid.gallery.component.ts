import { Component, ElementRef, OnDestroy, OnInit, computed, inject, viewChild, input, signal } from '@angular/core';
import {type Dimension, IRenderable} from '../../../../model/IRenderable';
import {GridMedia} from '../GridMedia';
import {RouterLink} from '@angular/router';
import {Thumbnail, ThumbnailManagerService,} from '../../thumbnailManager.service';
import {Config} from '../../../../../../common/config/public/Config';
import {PageHelper} from '../../../../model/page.helper';
import {PhotoDTO, PhotoMetadata,} from '../../../../../../common/entities/PhotoDTO';
import {SearchQueryTypes} from '../../../../../../common/entities/SearchQueryDTO';
import {AuthenticationService} from '../../../../model/network/authentication.service';
import {ExtensionService} from '../../../extension/extension.service';
import {ExtensionActionService} from '../../../extension/extension-action.service';

import {GalleryPhotoLoadingComponent} from './loading/loading.photo.grid.gallery.component';
import {NgIconComponent} from '@ng-icons/core';
import {DurationPipe} from '../../../../pipes/DurationPipe';
import {SafeHtmlPipe} from '../../../../pipes/SafeHTMLPipe';
import {ExtensionActionUtils} from '../../../../../../common/ExtensionActionUtils';
import type {ClientExtensionAction} from '../../../extension/extension.service';
import {SearchQueryUtils} from '../../../../../../common/SearchQueryUtils';
import {QueryService} from '../../../../model/query.service';
import {ScrollRestorationService} from '../../../../model/scroll-restoration.service';

@Component({
  selector: 'app-gallery-grid-photo',
  templateUrl: './photo.grid.gallery.component.html',
  styleUrl: './photo.grid.gallery.component.css',
  imports: [
    GalleryPhotoLoadingComponent,
    NgIconComponent,
    RouterLink,
    DurationPipe,
    SafeHtmlPipe
]
})
export class GalleryPhotoComponent implements IRenderable, OnInit, OnDestroy {
  private thumbnailService = inject(ThumbnailManagerService);
  private authService = inject(AuthenticationService);
  private extensionService = inject(ExtensionService);
  private extensionActionService = inject(ExtensionActionService);
  private elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private queryService = inject(QueryService);
  private scrollRestoration = inject(ScrollRestorationService);

  readonly gridMedia = input.required<GridMedia>();
  // the grid rendered this photo already (e.g. it was scrolled out and back): it shows up at once, without fading in again
  readonly shownBefore = input(false);
  readonly imageRef = viewChild<ElementRef>('img');
  readonly container = viewChild.required<ElementRef>('photoContainer');

  thumbnail!: Thumbnail; // set by ngOnInit()
  readonly infoBarVisible = signal(false);
  animationTimer: number | null = null;

  readonly SearchQueryTypes: typeof SearchQueryTypes = SearchQueryTypes;
  searchEnabled = true;

  wasInView: boolean | null = null;
  loaded = false;
  // only a photo shown the first time fades in: browser back and forward or a scroll back show the same photos again at once
  fadeIn = true;

  // the query params of the link to this media in the lightbox
  readonly lightboxLink = computed(() => this.queryService.getLightboxLink(this.gridMedia().media));
  readonly isVideo = computed((): boolean => this.gridMedia().isVideo());
  readonly isLivePhoto = computed((): boolean => this.gridMedia().isLivePhoto());
  readonly hasPositionData = computed((): boolean => this.gridMedia().hasPositionData());

  readonly title = computed((): string => {
    if (Config.Gallery.captionFirstNaming === false) {
      return this.gridMedia().media.name;
    }
    const caption = (this.gridMedia().media as PhotoDTO).metadata.caption;
    if (caption) {
      if (caption.length > 20) {
        return (
          caption.substring(0, 17) +
          '...'
        );
      }
      return caption;
    }
    return this.gridMedia().media.name;
  });

  // the faces and keywords of the media with their search links, null if it has none
  readonly keywords = computed((): { value: string; type: SearchQueryTypes; link: string }[] | null => {
    const metadata = this.gridMedia().media.metadata as PhotoMetadata;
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

  readonly positionText = computed((): string => {
    const gridMedia = this.gridMedia();
    const positionData = (gridMedia?.media as PhotoDTO | undefined)?.metadata.positionData;
    if (!gridMedia || !gridMedia.isPhoto() || !positionData) {
      return '';
    }
    return ( //not much space in the gridview, so we only deliver city, or state or country
      positionData.city ||
      positionData.state ||
      positionData.country || ''
    ).trim();
  });

  readonly positionLink = computed((): string => SearchQueryUtils.urlifyExactMatch(SearchQueryTypes.position, this.positionText()));

  // the actions of extensions that match this media and the user, the always visible ones first
  private readonly matchingExtensionActions = computed((): { action: ClientExtensionAction, viewBox: string, clickable: boolean }[] => {
    const media = this.gridMedia().media;
    const role = this.authService.user()?.role;
    const actions = this.extensionService.mediaTileActions().filter(a => ExtensionActionUtils.matchesWhen(a.when, media, role));
    return [...actions.filter(a => a.alwaysVisible), ...actions.filter(a => !a.alwaysVisible)]
      .map(action => ({action, viewBox: action.svgIcon.viewBox || '0 0 512 512', clickable: !!action.action}));
  });

  // the hover-only buttons exist only while the tile is hovered (or focused)
  readonly extensionActions = computed(() =>
    this.infoBarVisible() ? this.matchingExtensionActions() : this.matchingExtensionActions().filter(a => a.action.alwaysVisible));

  constructor() {
    this.searchEnabled = this.authService.canSearch();
  }

  get ScrollListener(): boolean {
    return !this.thumbnail.Available && !this.thumbnail.Error;
  }

  ngOnInit(): void {
    this.thumbnail = this.thumbnailService.getThumbnail(this.gridMedia());
    this.fadeIn = this.scrollRestoration.restoreTarget() === null && !this.shownBefore();
  }

  ngOnDestroy(): void {
    this.thumbnail.destroy();

    if (this.animationTimer != null) {
      clearTimeout(this.animationTimer);
    }
  }

  isInView(): boolean {
    return (
      PageHelper.ScrollY <
      this.container().nativeElement.offsetTop +
      this.container().nativeElement.clientHeight &&
      PageHelper.ScrollY + window.innerHeight >
      this.container().nativeElement.offsetTop
    );
  }

  onScroll(): void {
    if (this.thumbnail.Available === true || this.thumbnail.Error === true) {
      return;
    }
    const isInView = this.isInView();
    if (this.wasInView !== isInView) {
      this.wasInView = isInView;
      this.thumbnail.Visible = isInView;
    }
  }

  mouseOver(): void {
    this.infoBarVisible.set(true);
    if (this.animationTimer != null) {
      clearTimeout(this.animationTimer);
      this.animationTimer = null;
    }
  }

  mouseOut(): void {
    if (this.animationTimer != null) {
      clearTimeout(this.animationTimer);
    }
    this.animationTimer = window.setTimeout((): void => {
      this.animationTimer = null;
      this.infoBarVisible.set(false);
    }, 500);
  }

  onExtensionActionClick(action: ClientExtensionAction, event: Event): void {
    event.stopPropagation();
    event.preventDefault();
    this.extensionActionService.click(action, this.gridMedia().media).catch(console.error);
  }

  // the position of the tile in the page; also while its thumbnail is loading (no <img> yet)
  public getDimension(): Dimension {
    const host = this.elementRef.nativeElement;
    if (!host.offsetParent) {
      return {
        top: 0,
        left: 0,
        width: 0,
        height: 0,
      };
    }
    const image = this.imageRef()?.nativeElement as HTMLImageElement;
    return {
      top: host.offsetTop,
      left: host.offsetLeft,
      width: image ? image.width : this.gridMedia().renderWidth,
      height: image ? image.height : this.gridMedia().renderHeight,
    };
  }
}
