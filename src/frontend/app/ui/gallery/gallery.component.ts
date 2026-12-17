import { Component, OnDestroy, OnInit, computed, inject, linkedSignal, signal, viewChild } from '@angular/core';
import {AuthenticationService} from '../../model/network/authentication.service';
import {ActivatedRoute, Params, Router} from '@angular/router';
import {ContentService} from './content.service';
import {GalleryGridComponent} from './grid/grid.gallery.component';
import {Config} from '../../../../common/config/public/Config';
import {ShareService} from './share.service';
import {NavigationService} from '../../model/navigation.service';
import {UserRoles} from '../../../../common/entities/UserDTO';
import {interval, Observable, Subscription} from 'rxjs';
import {PageHelper} from '../../model/page.helper';
import {MediaDTO} from '../../../../common/entities/MediaDTO';
import {QueryParams} from '../../../../common/QueryParams';
import {take} from 'rxjs/operators';
import {GallerySortingService, GroupedDirectoryContent} from './navigator/sorting.service';
import {FilterService} from './filter/filter.service';
import {PiTitleService} from '../../model/pi-title.service';
import {filterGPXFiles, GPXFilesFilterPipe} from '../../pipes/GPXFilesFilterPipe';
import {filterMDFiles} from '../../pipes/MDFilesFilterPipe';
import {ContentLoaderService} from './contentLoader.service';
import {GalleryLightboxComponent} from './lightbox/lightbox.gallery.component';
import {FrameComponent} from '../frame/frame.component';

import {RandomQueryBuilderGalleryComponent} from './random-query-builder/random-query-builder.gallery.component';
import {PhotoFrameBuilderGalleryComponent} from './photo-frame-builder/photo-frame-builder.gallery.component';
import {GalleryNavigatorComponent} from './navigator/navigator.gallery.component';
import {DirectoriesComponent} from './directories/directories.component';
import {GalleryBlogComponent} from './blog/blog.gallery.component';
import {GalleryMapComponent} from './map/map.gallery.component';
import {ReloadAfterUpgradeComponent} from '../../model/lazy-loading';
import {ContentWrapperWithError} from '../../../../common/entities/ContentWrapper';
import {SearchQueryUtils} from '../../../../common/SearchQueryUtils';
import {UploaderService} from './uploader/uploader.service';
import {GalleryService} from './gallery.service';
import {UploaderComponent} from './uploader/uploader.gallery.component';
import {NgIconComponent} from '@ng-icons/core';
import {SpinnerComponent} from '../utils/spinner/spinner.component';
import {LightboxService} from './lightbox/lightbox.service';
import {EmptyStateComponent} from '../utils/empty-state/empty-state.component';
import {SearchQueryParserService} from './search/search-query-parser.service';
import {GallerySectionsComponent} from '../extension/gallery-sections/gallery-sections.component';

@Component({
  selector: 'app-gallery',
  host: {
    '(dragover)': 'onDragOver($event)',
    '(dragleave)': 'onDragLeave($event)',
    '(drop)': 'onDrop($event)',
    '(contextmenu)': 'onMediaSaveAttempt($event)',
    '(dragstart)': 'onMediaSaveAttempt($event)',
    '[class.prevent-download]': '!canDownload()'
  },
  templateUrl: './gallery.component.html',
  styleUrl: './gallery.component.css',
  imports: [
    GalleryLightboxComponent,
    FrameComponent,
    RandomQueryBuilderGalleryComponent,
    PhotoFrameBuilderGalleryComponent,
    GalleryNavigatorComponent,
    DirectoriesComponent,
    GalleryBlogComponent,
    GalleryMapComponent,
    ReloadAfterUpgradeComponent,
    GalleryGridComponent,
    GPXFilesFilterPipe,
    UploaderComponent,
    EmptyStateComponent,
    NgIconComponent,
    SpinnerComponent,
    GallerySectionsComponent
]
})
export class GalleryComponent implements OnInit, OnDestroy {
  contentLoader = inject(ContentLoaderService);
  contentService = inject(ContentService);
  galleryService = inject(GalleryService);
  private authService = inject(AuthenticationService);
  protected readonly canDownload = this.authService.canDownload;
  private router = inject(Router);
  private shareService = inject(ShareService);
  private route = inject(ActivatedRoute);
  private navigation = inject(NavigationService);
  private filterService = inject(FilterService);
  private sortingService = inject(GallerySortingService);
  private piTitleService = inject(PiTitleService);
  uploaderService = inject(UploaderService);
  private searchQueryParser = inject(SearchQueryParserService);
  private lightboxService = inject(LightboxService);

  readonly grid = viewChild(GalleryGridComponent);

  public readonly showSearchBar = signal(false);
  public readonly showShare = signal(false);
  public readonly showRandomPhotoBuilder = signal(false);
  public blogOpen = Config.Gallery.TopBlogStartsOpen;

  config = Config;
  // the remaining time of the sharing; hours, minutes and seconds are two digits
  public readonly countDown = signal<{
    day: number;
    hour: string;
    minute: string;
    second: string;
  } | null>(null);
  public readonly mapEnabled: boolean;
  // keeps showing the previous content while the next one loads
  public readonly directoryContent = linkedSignal<GroupedDirectoryContent | null, GroupedDirectoryContent | null | undefined>({
    source: this.contentService.sortedFilteredContent,
    computation: (content, previous) => content ?? previous?.value
  });
  // the photos and videos of all groups, for the map
  public readonly media = computed((): MediaDTO[] =>
    this.directoryContent()?.mediaGroups.flatMap((mediaGroup) => mediaGroup.media) ?? []
  );
  public readonly isMediaWithLocation = computed((): boolean =>
    this.media().some((m) => !!m.metadata?.positionData?.GPSData?.longitude)
  );
  // a loaded folder or search result without anything in it (the filters are not taken into account)
  public readonly emptyState = computed((): { icon: string, message: string, hint?: string, upload?: boolean } | null => {
    const content = this.contentLoader.content();
    if (content.error) {
      return null;
    }
    const isEmpty = (c: { directories?: unknown[], media?: unknown[] }): boolean =>
      !c.directories?.length && !c.media?.length;
    if (content.searchResult && isEmpty(content.searchResult)) {
      const query = this.searchQueryParser.stringify(content.searchResult.searchQuery);
      return {
        icon: 'ionSearchOutline',
        message: $localize`Search for "${query}:QUERY:" matched nothing.`,
        hint: $localize`Check the spelling or try fewer words.`
      };
    }
    // *.pg2conf files (e.g. the .uploader.pg2conf that allows uploading) are not shown, so they do not count as content
    const shownMetaFiles = content.directory?.metaFile?.filter((m) => !m.name.toLowerCase().endsWith('.pg2conf'));
    if (content.directory && content.directory.isPartial !== true && isEmpty(content.directory) && !shownMetaFiles?.length) {
      if (this.uploaderService.canUpload()) {
        return {
          icon: 'ionFolderOpenOutline',
          message: $localize`This folder is empty.`,
          hint: $localize`Upload some photos: drop them here or use the button below.`,
          upload: true
        };
      }
      return {icon: 'ionFolderOpenOutline', message: $localize`This folder is empty.`};
    }
    return null;
  });
  // a photo frame (a playing slideshow) with nothing to show (#1313)
  public readonly isEmptyFrame = computed((): boolean => this.lightboxService.playback() && this.emptyState() !== null);
  public isUploadOver = false;
  // the server was asked once whether the sharing ended, when its countdown reached zero
  private expiryChecked = false;
  private $counter!: Observable<number>; // set by ngOnInit()
  private subscription: { route: Subscription | null, timer: Subscription | null } = {
    route: null,
    timer: null,
  };

  constructor() {
    this.mapEnabled = Config.Map.enabled;
    PageHelper.showScrollY('gallery');
  }

  get ContentWrapper(): ContentWrapperWithError {
    return this.contentLoader.content();
  }

  get ShowMarkDown(): boolean {
    const metaFile = this.directoryContent()?.metaFile;
    return this.config.MetaFile.markdown && !!metaFile && (filterMDFiles(metaFile)?.length ?? 0) > 0;
  }

  get ShowMap(): boolean {
    return (this.isMediaWithLocation() || filterGPXFiles(this.directoryContent()?.metaFile).length > 0) && this.mapEnabled;
  }

  updateTimer(t: number): void {
    const sharing = this.shareService.sharing();
    if (sharing == null) {
      return;
    }
    // if the timer is longer than 10 years, just do not show it
    if (
      (sharing.expires - Date.now()) /
      1000 /
      86400 /
      365 >
      10
    ) {
      return;
    }

    // never below zero (#1307)
    t = Math.max(0, Math.floor(
      (sharing.expires - Date.now()) / 1000
    ));
    if (t === 0 && !this.expiryChecked) {
      // the server decides whether the sharing ended (the clock of the browser can be off):
      // for an ended one it answers 401, and the guest gets the invalid link page
      this.expiryChecked = true;
      this.contentLoader.reloadCurrentContent().catch(console.error);
    }
    const day = Math.floor(t / 86400);
    t -= day * 86400;
    const hour = Math.floor(t / 3600) % 24;
    t -= hour * 3600;
    const minute = Math.floor(t / 60) % 60;
    t -= minute * 60;
    const second = t % 60;
    const twoDigits = (n: number): string => ('0' + n).slice(-2);
    this.countDown.set({day, hour: twoDigits(hour), minute: twoDigits(minute), second: twoDigits(second)});
  }

  ngOnDestroy(): void {
    if (this.subscription.route !== null) {
      this.subscription.route.unsubscribe();
    }
    if (this.subscription.timer !== null) {
      this.subscription.timer.unsubscribe();
    }
  }

  async ngOnInit(): Promise<boolean | undefined> {
    await this.shareService.wait();
    if (!this.authService.isAuthenticated()) {
      return this.navigation.toLogin();
    }
    this.showSearchBar.set(this.authService.canSearch());
    this.showShare.set(
      Config.Sharing.enabled &&
      this.authService.isAuthorized(UserRoles.User));
    this.showRandomPhotoBuilder.set(
      Config.RandomPhoto.enabled &&
      this.authService.isAuthorized(UserRoles.User));
    this.subscription.route = this.route.params.subscribe(this.onRoute);

    if (this.shareService.isSharing()) {
      this.$counter = interval(1000);
      this.subscription.timer = this.$counter.subscribe((x): void =>
        this.updateTimer(x)
      );
    }
    return undefined;
  }

  retry(): void {
    this.contentLoader.reloadCurrentContent().catch(console.error);
  }

  /**
   * A sharing that prevents downloading blocks "Save image as" (right click) and dragging the photos and videos out.
   * Not bulletproof: anything the browser shows can still be saved.
   */
  onMediaSaveAttempt(event: Event): void {
    const target = event.target as HTMLElement | null;
    if (!this.canDownload() && (target?.tagName === 'IMG' || target?.tagName === 'VIDEO')) {
      event.preventDefault();
    }
  }

  onDragOver(event: DragEvent): void {
    if (this.uploaderService.canUpload()) {
      event.preventDefault();
      event.stopPropagation();
      this.isUploadOver = true;
    }
  }

  onDragLeave(event: DragEvent): void {
    if (this.uploaderService.canUpload()) {
      event.preventDefault();
      event.stopPropagation();
      this.isUploadOver = false;
    }
  }

  onDrop(event: DragEvent): void {
    if (this.uploaderService.canUpload()) {
      event.preventDefault();
      event.stopPropagation();
      this.isUploadOver = false;
      const files = event.dataTransfer?.files;
      if (files && files.length > 0) {
        this.uploaderService.uploadFiles(files);
      }
    }
  }

  private onRoute = async (params: Params): Promise<void> => {
    const searchQuery = SearchQueryUtils.parseURLifiedQuery(params[QueryParams.gallery.search.query]);
    if (searchQuery && !SearchQueryUtils.isKnownQuery(searchQuery)) {
      this.contentLoader.showBrokenSearchLink();
      return;
    }
    if (searchQuery) {
      this.contentLoader.search(searchQuery).catch(console.error);
      this.piTitleService.setSearchTitle(searchQuery);
      return;
    }

    if (
      params[QueryParams.gallery.sharingKey_params] &&
      params[QueryParams.gallery.sharingKey_params] !== ''
    ) {
      const sharing = await this.shareService.currentSharing
        .pipe(take(1))
        .toPromise();
      const qParams: Record<string, string | null> = {};
      qParams[QueryParams.gallery.sharingKey_query] =
        this.shareService.getSharingKey();
      const route = this.shareService.getDefaultRoute(sharing);
      if (!route) {
        console.error('Sharing has nothing to open');
        return;
      }
      this.router
        .navigate(route, {queryParams: qParams})
        .catch(console.error);
      return;
    }

    let directoryName = params[QueryParams.gallery.directory];
    directoryName = directoryName || '';

    this.piTitleService.setDirectoryTitle(directoryName);
    this.contentLoader.loadDirectory(directoryName);
  };

}
