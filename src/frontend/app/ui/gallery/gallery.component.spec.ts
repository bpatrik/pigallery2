import {ComponentFixture, TestBed} from '@angular/core/testing';
import {ActivatedRoute, provideRouter} from '@angular/router';
import {BehaviorSubject, of} from 'rxjs';
import {ChangeDetectorRef, signal} from '@angular/core';
import {provideHttpClient, withXhr} from '@angular/common/http';
import {provideHttpClientTesting} from '@angular/common/http/testing';

import {GalleryComponent} from './gallery.component';
import {ContentLoaderService} from './contentLoader.service';
import {ContentService} from './content.service';
import {AuthenticationService} from '../../model/network/authentication.service';
import {ShareService} from './share.service';
import {NavigationService} from '../../model/navigation.service';
import {FilterService} from './filter/filter.service';
import {GallerySortingService, GroupedDirectoryContent} from './navigator/sorting.service';
import {PiTitleService} from '../../model/pi-title.service';
import {Config} from '../../../../common/config/public/Config';
import {LeafletMarkerClusterModule} from '@bluehalo/ngx-leaflet-markercluster';
import {GalleryCacheService} from './cache.gallery.service';
import {ContentWrapperWithError} from '../../../../common/entities/ContentWrapper';
import {FullScreenService} from './fullscreen.service';
import {OverlayService} from './overlay.service';
import {QueryService} from '../../model/query.service';
import {NotificationService} from '../../model/notification.service';
import {GalleryNavigatorService} from './navigator/navigator.service';
import {SortingMethod} from '../../../../common/entities/SortingMethods';
import {GridSizes} from '../../../../common/entities/GridSizes';
import {PhotoDTO} from '../../../../common/entities/PhotoDTO';
import {MediaDTO} from '../../../../common/entities/MediaDTO';
import {SearchQueryParserService} from './search/search-query-parser.service';
import {BlogService, GroupedMarkdown} from './blog/blog.service';
import {UploaderService} from './uploader/uploader.service';
import {ThemeService} from '../../model/theme.service';
import {DeviceHelper} from '../../model/device.helper';
import {provideIcons} from '@ng-icons/core';
import {appIcons} from '../../icons';
import {By} from '@angular/platform-browser';
import {GalleryGridComponent} from './grid/grid.gallery.component';
import {LightboxService} from './lightbox/lightbox.service';
import {SearchResultDTO} from '../../../../common/entities/SearchResultDTO';
import {ExtensionService} from '../extension/extension.service';


// Mock services
class MockContentLoaderService {
  readonly content = signal<ContentWrapperWithError | null>({} as ContentWrapperWithError);
  loadDirectory = vi.fn();
  search = vi.fn().mockReturnValue(Promise.resolve());
  readonly canRetry = signal(false);
  reloadCurrentContent = vi.fn().mockReturnValue(Promise.resolve());
  showBrokenSearchLink = vi.fn();

  constructor(private initialContent: ContentWrapperWithError | null = null) {
    if (initialContent) {
      this.content.set(initialContent);
    }
  }
}

class MockContentService {
  readonly sortedFilteredContent = signal<GroupedDirectoryContent | null>(null);
}

class MockAuthenticationService {
  readonly user = signal(null);
  isAuthenticated = vi.fn().mockReturnValue(true);
  canSearch = vi.fn().mockReturnValue(true);
  canDownload = vi.fn().mockReturnValue(true);
  isAuthorized = vi.fn().mockReturnValue(true);
  isAdmin = vi.fn().mockReturnValue(false);
  logout = vi.fn(); // Also add logout method if needed
}

class MockShareService {
  readonly sharing = signal(null);
  currentSharing = new BehaviorSubject(null);

  wait = vi.fn().mockReturnValue(Promise.resolve());
  isSharing = vi.fn().mockReturnValue(false);
  getSharingKey = vi.fn().mockReturnValue('test-key');
}

class MockNavigationService {
  readonly url = signal('/gallery');
  toLogin = vi.fn().mockReturnValue(Promise.resolve(true));
  toGallery = vi.fn().mockReturnValue(Promise.resolve(true));
}

class MockFilterService {
  readonly filteredContent = signal({content: null, filters: {areFiltersActive: false}});
}

class MockCacheService {
  getThemeMode(): any {
    return null;
  }

  setThemeMode = vi.fn();
}

class MockBlogService{
  getMarkDowns(): GroupedMarkdown[] {
    return [];
  }
}


class MockGallerySortingService {
  readonly sorting = signal({} as SortingMethod);
  readonly grouping = signal({} as SortingMethod);
  isDefaultSortingAndGrouping = vi.fn().mockReturnValue(of(true));
}

class MockPiTitleService {
  setSearchTitle = vi.fn();
  setDirectoryTitle = vi.fn();
}

class MockUploaderService{
  public uploadProgress: unknown[] = [];
  readonly canUpload = signal(false);
  uploadFiles = vi.fn();
}

// the map reads the dark mode; the real service needs window.matchMedia, which jsdom lacks
class MockThemeService {
  readonly darkMode = signal(false);
}


describe('GalleryComponent', () => {
  let component: GalleryComponent;
  let fixture: ComponentFixture<GalleryComponent>;
  let mockContentLoader: MockContentLoaderService;
  let mockAuthService: MockAuthenticationService;
  let mockShareService: MockShareService;
  let mockCacheService: MockCacheService;
  const playback = signal(false);

  const setSortedContent = (content: GroupedDirectoryContent): void =>
    (TestBed.inject(ContentService) as unknown as MockContentService).sortedFilteredContent.set(content);

  const setUp = async () => {
    // Reset Config to default state
    Config.load();
    Config.Server.languages = ['en'];
    // the frame asks for it; it needs window.matchMedia, which jsdom lacks
    vi.spyOn(DeviceHelper, 'isTouchDevice').mockReturnValue(false);

    mockContentLoader = new MockContentLoaderService();
    mockAuthService = new MockAuthenticationService();
    mockShareService = new MockShareService();
    mockCacheService = new MockCacheService();
    playback.set(false);

    await TestBed.configureTestingModule({
      imports: [GalleryComponent],
      providers: [
        provideIcons(appIcons),
        ChangeDetectorRef,
        {provide: GalleryCacheService, useValue: mockCacheService},
        {provide: ContentLoaderService, useValue: mockContentLoader},
        {provide: ContentService, useClass: MockContentService},
        {provide: AuthenticationService, useValue: mockAuthService},
        {provide: ShareService, useValue: mockShareService},
        {provide: NavigationService, useClass: MockNavigationService},
        {provide: FilterService, useClass: MockFilterService},
        {provide: GallerySortingService, useClass: MockGallerySortingService},
        {provide: PiTitleService, useClass: MockPiTitleService},
        {provide: BlogService, useClass: MockBlogService},
        {provide: UploaderService, useClass: MockUploaderService},
        {provide: ThemeService, useClass: MockThemeService},
        {provide: LightboxService, useValue: {playback}},
        // no sections: their own spec shows them
        {provide: ExtensionService, useValue: {gallerySections: signal([]), lightboxContentSections: signal([]), galleryNavbarActions: signal([])}},
        {provide: FullScreenService, useValue: {mock: vi.fn()}},
        {provide: OverlayService, useValue: {mock: vi.fn()}},
        {provide: QueryService, useValue: {params: signal({}), getParams: vi.fn(), getMediaStringId: vi.fn(), getParamsForDirs: vi.fn()}},
        {provide: NotificationService, useValue: {mock: vi.fn()}},
        {
          provide: GalleryNavigatorService, useValue: {
            isDefaultGridSize: () => true,
            girdSize: signal(GridSizes.medium)
          }
        },
        {provide: SearchQueryParserService, useValue: {stringify: () => ''}},
        {
          provide: ActivatedRoute,
          useValue: {
            params: of({}),
            queryParams: of({})
          }
        },
        LeafletMarkerClusterModule,
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        provideRouter([])
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(GalleryComponent);
    component = fixture.componentInstance;
  };

  beforeEach(setUp);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should initialize with default values', () => {
    expect(component.showSearchBar()).toBe(false);
    expect(component.showShare()).toBe(false);
    expect(component.showRandomPhotoBuilder()).toBe(false);
    expect(component.blogOpen).toBe(Config.Gallery.TopBlogStartsOpen);
    expect(component.mapEnabled).toBe(Config.Map.enabled);
  });

  describe('ContentWrapper getter', () => {
    it('should return the current content from contentLoader', () => {
      const testContent = {} as ContentWrapperWithError;
      testContent.directory = {name: 'test', path: 'test'} as any;
      mockContentLoader.content.set(testContent);

      expect(component.ContentWrapper).toBe(testContent);
    });

    it('should return null when contentLoader has no content', () => {
      mockContentLoader.content.set(null);
      expect(component.ContentWrapper).toBeNull();
    });
  });

  describe('photo frame whose search matches nothing (#1313)', () => {
    const noMatch = {searchResult: {searchQuery: {}, directories: [], media: []} as unknown as SearchResultDTO} as ContentWrapperWithError;

    it('should show a full screen message without the gallery around it', () => {
      playback.set(true);
      mockContentLoader.content.set(noMatch);
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('.empty-frame')?.textContent).toContain('No photos match this frame.');
      expect(el.querySelector('app-frame')?.classList).toContain('d-none');
    });

    it('should show the gallery with the empty search message when it is not a frame', () => {
      mockContentLoader.content.set(noMatch);
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('.empty-frame')).toBeNull();
      expect(el.querySelector('app-frame')?.classList).not.toContain('d-none');
    });
  });

  describe('empty folder', () => {
    const emptyDir = (metaFile: { name: string }[]): ContentWrapperWithError =>
      ({directory: {name: 'empty', path: './', directories: [], media: [], metaFile}} as unknown as ContentWrapperWithError);
    const emptyState = (): HTMLElement | null =>
      (fixture.nativeElement as HTMLElement).querySelector('app-frame app-empty-state');

    it('should say that it is empty', () => {
      mockContentLoader.content.set(emptyDir([]));
      fixture.detectChanges();

      expect(emptyState()?.textContent).toContain('This folder is empty.');
      expect(emptyState()?.querySelector('button')).toBeNull();
    });

    it('should offer an upload when the folder only holds its .uploader.pg2conf', () => {
      (TestBed.inject(UploaderService) as unknown as MockUploaderService).canUpload.set(true);
      mockContentLoader.content.set(emptyDir([{name: '.uploader.pg2conf'}]));
      fixture.detectChanges();

      expect(emptyState()?.textContent).toContain('Upload some photos');
      const uploader = TestBed.inject(UploaderService) as unknown as MockUploaderService;
      const input = emptyState()?.querySelector('input[type=file]') as HTMLInputElement;
      input.dispatchEvent(new Event('change'));
      expect(uploader.uploadFiles).toHaveBeenCalled();
    });

    it('should not show the empty state when the folder has a markdown file', () => {
      mockContentLoader.content.set(emptyDir([{name: 'index.md'}]));
      fixture.detectChanges();

      expect(emptyState()).toBeNull();
    });
  });

  describe('countdown of a sharing (#1307)', () => {
    const NOW = new Date(2026, 10, 12, 12, 0, 0).getTime();

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const expiresIn = (ms: number): void =>
      (mockShareService.sharing as unknown as ReturnType<typeof signal<{ expires: number } | null>>).set({expires: NOW + ms});

    it('should show the time left', () => {
      expiresIn(((24 + 1) * 60 + 1) * 60 * 1000 + 1000);
      component.updateTimer(0);
      expect(component.countDown()).toEqual({day: 1, hour: '01', minute: '01', second: '01'});
      expect(mockContentLoader.reloadCurrentContent).not.toHaveBeenCalled();
    });

    // the server decides whether the sharing ended: the browser's clock can be off
    it('should stop at zero and ask the server once', () => {
      expiresIn(-5000);
      component.updateTimer(0);
      vi.setSystemTime(NOW + 1000);
      component.updateTimer(1);

      expect(component.countDown()).toEqual({day: 0, hour: '00', minute: '00', second: '00'});
      expect(mockContentLoader.reloadCurrentContent).toHaveBeenCalledTimes(1);
    });
  });

  describe('when caching is disabled', () => {
    beforeEach(async () => {
      // Reset TestBed before reconfiguring
      TestBed.resetTestingModule();
      // Simulate caching disabled scenario
      Config.Gallery.enableCache = false;
      await setUp();
    });

    afterEach(() => {
      // Reset config after each test in this describe block
      Config.Gallery.enableCache = true;
    });


    it('should handle null ContentWrapper gracefully', () => {
      // Simulate the scenario when cache is disabled and ContentWrapper is null
      mockContentLoader.content.set(null);
      fixture.detectChanges();

      expect(component.ContentWrapper).toBeNull();
      expect(() => fixture.detectChanges()).not.toThrow();
    });

    it('should not crash when accessing ContentWrapper properties with null value', () => {
      mockContentLoader.content.set(null);
      fixture.detectChanges();

      // These should not throw errors due to the null checks in the template
      expect(() => {
        void component.ContentWrapper?.error;
        void component.ContentWrapper?.directory;
        void component.ContentWrapper?.searchResult;
      }).not.toThrow();
    });

    it('should render template correctly with null ContentWrapper', () => {
      mockContentLoader.content.set(null);
      fixture.detectChanges();

      const compiled = fixture.nativeElement;

      // Main content container should not be visible when ContentWrapper is null
      const mainContainer = compiled.querySelector('.app-gallery-body');
      expect(mainContainer).toBeNull();

      // Spinner container should also not be visible
      const spinnerContainer = compiled.querySelector('.spinner-container');
      expect(spinnerContainer).toBeNull();
    });

    it('should show main content when ContentWrapper is not null', () => {
      const contentWrapper = {} as ContentWrapperWithError;
      contentWrapper.directory = {name: 'test', path: 'test'} as any;
      mockContentLoader.content.set(contentWrapper);
      fixture.detectChanges();

      const compiled = fixture.nativeElement;
      const mainContainer = compiled.querySelector('.app-gallery-body');
      expect(mainContainer).toBeTruthy();
    });
  });

  describe('error handling', () => {
    it('should display error message when ContentWrapper has error', () => {
      const contentWrapper = {} as ContentWrapperWithError;
      contentWrapper.error = 'Test error message';
      mockContentLoader.content.set(contentWrapper);
      fixture.detectChanges();

      const compiled = fixture.nativeElement;
      const errorAlert = compiled.querySelector('.alert-danger');
      expect(errorAlert).toBeTruthy();
      expect(errorAlert.textContent.trim()).toBe('Test error message');
    });

    it('should not show error alert when there is no error', () => {
      const contentWrapper = {} as ContentWrapperWithError;
      contentWrapper.directory = {name: 'test', path: 'test'} as any;
      mockContentLoader.content.set(contentWrapper);
      fixture.detectChanges();

      const compiled = fixture.nativeElement;
      const errorAlert = compiled.querySelector('.alert-danger');
      expect(errorAlert).toBeNull();
    });
  });

  // #1260: the map only got the photos
  it('should give both the photos and the videos to the map', () => {
    const media = (name: string): MediaDTO => ({name, directory: {path: './', name: '.'}} as unknown as MediaDTO);
    setSortedContent({
      directories: [],
      mediaGroups: [{name: '2023', media: [media('a.jpg'), media('b.mp4')]}, {name: '2024', media: [media('c.MOV')]}],
      metaFile: []
    });
    expect(component.media().map(m => m.name)).toEqual(['a.jpg', 'b.mp4', 'c.MOV']);
  });

  it('should have the places of the sections of extensions: above the folders, below them and above the photos', () => {
    mockContentLoader.content.set({directory: {path: './', name: '.', directories: [], media: [], metaFile: []}} as unknown as ContentWrapperWithError);
    setSortedContent({directories: [], mediaGroups: [], metaFile: []});
    fixture.detectChanges();
    const places = [...(fixture.nativeElement as HTMLElement).querySelectorAll('app-extension-gallery-sections')]
      .map(p => p.getAttribute('position') + ' before ' + p.nextElementSibling?.tagName.toLowerCase());
    // the blog and the map would come after belowFolders, they are not shown here
    expect(places).toEqual([
      'aboveFolders before app-gallery-directories',
      'belowFolders before app-extension-gallery-sections',
      'abovePhotos before app-gallery-grid'
    ]);
  });

  describe('content display', () => {
    it('should show directory content when available', () => {
      const contentWrapper = {} as ContentWrapperWithError;
      contentWrapper.directory = {
        name: 'test',
        path: 'test',
        directories: [],
        media: [],
        metaFile: []
      } as any;
      mockContentLoader.content.set(contentWrapper);

      setSortedContent({
        directories: [],
        mediaGroups: [],
        metaFile: []
      });

      fixture.detectChanges();

      const compiled = fixture.nativeElement;
      const galleryGrid = compiled.querySelector('app-gallery-grid');
      expect(galleryGrid).toBeTruthy();
    });

    it('should show search result when available', () => {
      const contentWrapper = {} as ContentWrapperWithError;
      contentWrapper.searchResult = {
        media: [],
        directories: [],
        resultOverflow: false
      } as any;
      mockContentLoader.content.set(contentWrapper);
      fixture.detectChanges();

      const compiled = fixture.nativeElement;
      const galleryGrid = compiled.querySelector('app-gallery-grid');
      expect(galleryGrid).toBeTruthy();
    });

    it('should show search result overflow warning when applicable', () => {
      const contentWrapper = {} as ContentWrapperWithError;
      contentWrapper.searchResult = {
        media: [],
        directories: [],
        resultOverflow: true
      } as any;
      mockContentLoader.content.set(contentWrapper);
      fixture.detectChanges();

      const compiled = fixture.nativeElement;
      const overflowAlert = compiled.querySelector('.alert-info');
      expect(overflowAlert).toBeTruthy();
      expect(overflowAlert.textContent).toContain('Too many results');
    });

    // #1309: the alert tells to refine the search, the results that came back are still shown
    it('should still show the results of a search with too many results', () => {
      const photos = ['sunset.jpg', '東京.jpg'].map(name => ({
        name,
        directory: {path: './', name: 'Vacation'},
        metadata: {size: {width: 400, height: 300}, creationDate: 0}
      })) as unknown as PhotoDTO[];
      mockContentLoader.content.set({
        searchResult: {media: photos, directories: [], metaFile: [], resultOverflow: true}
      } as unknown as ContentWrapperWithError);
      setSortedContent({directories: [], mediaGroups: [{name: '', media: photos}], metaFile: []} as unknown as GroupedDirectoryContent);
      fixture.detectChanges();

      const compiled = fixture.nativeElement as HTMLElement;
      expect(compiled.querySelector('.alert-info')?.textContent?.trim()).toBe('Too many results to show. Refine your search.');
      const grid = fixture.debugElement.query(By.directive(GalleryGridComponent)).componentInstance as GalleryGridComponent;
      expect(grid.mediaGroups().flatMap(g => g.media).map(m => m.name)).toEqual(['sunset.jpg', '東京.jpg']);
    });
  });

  describe('spinner display', () => {
    it('should show spinner when directory is partial', () => {
      const contentWrapper = {} as ContentWrapperWithError;
      contentWrapper.directory = {
        name: 'test',
        path: 'test',
        isPartial: true
      } as any;
      mockContentLoader.content.set(contentWrapper);
      fixture.detectChanges();

      const compiled = fixture.nativeElement;
      const spinner = compiled.querySelector('.spinner');
      expect(spinner).toBeTruthy();
    });

    it('should not show spinner when directory is complete', () => {
      const contentWrapper = {} as ContentWrapperWithError;
      contentWrapper.directory = {
        name: 'test',
        path: 'test',
        isPartial: false
      } as any;
      mockContentLoader.content.set(contentWrapper);
      fixture.detectChanges();

      const compiled = fixture.nativeElement;
      const spinner = compiled.querySelector('.spinner');
      expect(spinner).toBeNull();
    });

    it('should not show spinner when there is an error', () => {
      const contentWrapper = {} as ContentWrapperWithError;
      contentWrapper.error = 'Test error';
      mockContentLoader.content.set(contentWrapper);
      fixture.detectChanges();

      const compiled = fixture.nativeElement;
      const spinner = compiled.querySelector('.spinner');
      expect(spinner).toBeNull();
    });

    it('should not show spinner when there is search result', () => {
      const contentWrapper = {} as ContentWrapperWithError;
      contentWrapper.searchResult = {
        media: [],
        directories: [],
        resultOverflow: false
      } as any;
      mockContentLoader.content.set(contentWrapper);
      fixture.detectChanges();

      const compiled = fixture.nativeElement;
      const spinner = compiled.querySelector('.spinner');
      expect(spinner).toBeNull();
    });
  });

  describe('authentication and permissions', () => {
    it('should set showSearchBar based on authentication', async () => {
      mockAuthService.canSearch.mockReturnValue(true);
      await component.ngOnInit();
      expect(component.showSearchBar()).toBe(true);

      mockAuthService.canSearch.mockReturnValue(false);
      await component.ngOnInit();
      expect(component.showSearchBar()).toBe(false);
    });

    it('should set showShare based on config and authorization', async () => {
      Config.Sharing.enabled = true;
      mockAuthService.isAuthorized.mockReturnValue(true);
      await component.ngOnInit();
      expect(component.showShare()).toBe(true);

      Config.Sharing.enabled = false;
      await component.ngOnInit();
      expect(component.showShare()).toBe(false);
    });

    it('should set showRandomPhotoBuilder based on config and authorization', async () => {
      Config.RandomPhoto.enabled = true;
      mockAuthService.isAuthorized.mockReturnValue(true);
      await component.ngOnInit();
      expect(component.showRandomPhotoBuilder()).toBe(true);

      Config.RandomPhoto.enabled = false;
      await component.ngOnInit();
      expect(component.showRandomPhotoBuilder()).toBe(false);
    });

    describe('sharing that prevents downloading (#1158)', () => {
      // right click (and a long press on Android) and dragging a photo out; returns whether it got blocked
      const blocked = (type: 'contextmenu' | 'dragstart', tag: 'img' | 'video' | 'div'): boolean => {
        const element = document.createElement(tag);
        fixture.nativeElement.appendChild(element);
        const event = new Event(type, {bubbles: true, cancelable: true});
        element.dispatchEvent(event);
        element.remove();
        return event.defaultPrevented;
      };

      it('should block saving the photos and videos', () => {
        mockAuthService.canDownload.mockReturnValue(false);
        fixture.detectChanges();
        expect(fixture.nativeElement.classList.contains('prevent-download'), 'no long press menu on iOS').toBe(true);
        for (const type of ['contextmenu', 'dragstart'] as const) {
          expect(blocked(type, 'img'), type + ' img').toBe(true);
          expect(blocked(type, 'video'), type + ' video').toBe(true);
          expect(blocked(type, 'div'), type + ' anything else').toBe(false);
        }
      });

      it('should not block anything otherwise', () => {
        fixture.detectChanges();
        expect(fixture.nativeElement.classList.contains('prevent-download')).toBe(false);
        expect(blocked('contextmenu', 'img')).toBe(false);
        expect(blocked('dragstart', 'img')).toBe(false);
      });
    });
  });

  describe('component lifecycle', () => {
    it('should properly clean up subscriptions on destroy', () => {
      component.ngOnDestroy();
      // If there were subscription errors, they would be thrown here
      expect(() => component.ngOnDestroy()).not.toThrow();
    });
  });

  describe('ShowMarkDown getter', () => {
    it('should return true when markdown is enabled and metaFile has MD files', () => {
      Config.MetaFile.markdown = true;
      setSortedContent({
        directories: [],
        mediaGroups: [],
        metaFile: [{name: 'README.md'} as any]
      });

      expect(component.ShowMarkDown).toBe(true);
    });

    it('should return false when markdown is disabled', () => {
      Config.MetaFile.markdown = false;
      setSortedContent({
        directories: [],
        mediaGroups: [],
        metaFile: [{name: 'README.md'} as any]
      });

      expect(component.ShowMarkDown).toBe(false);
    });
  });

  describe('ShowMap getter', () => {
    it('should return true when photos have GPS data and map is enabled', () => {
      setSortedContent({
        directories: [],
        metaFile: [],
        mediaGroups: [{name: '', media: [{metadata: {positionData: {GPSData: {latitude: 47.5, longitude: 19.04}}}} as PhotoDTO]}]
      });
      expect(component.ShowMap).toBe(true);
    });

    it('should return false when map is disabled', () => {
      const originalMapEnabled = component.mapEnabled;
      (component as any).mapEnabled = false;
      setSortedContent({
        directories: [],
        metaFile: [],
        mediaGroups: [{name: '', media: [{metadata: {positionData: {GPSData: {latitude: 47.5, longitude: 19.04}}}} as PhotoDTO]}]
      });

      expect(component.ShowMap).toBe(false);

      (component as any).mapEnabled = originalMapEnabled;
    });
  });
});
