import {ComponentFixture, TestBed} from '@angular/core/testing';

import {GalleryPhotoComponent} from './photo.grid.gallery.component';
import {GridMedia} from '../GridMedia';
import {PhotoDTO, PhotoMetadata} from '../../../../../../common/entities/PhotoDTO';
import {ThumbnailManagerService} from '../../thumbnailManager.service';
import {AuthenticationService} from '../../../../model/network/authentication.service';
import {ExtensionService} from '../../../extension/extension.service';
import {ExtensionActionService} from '../../../extension/extension-action.service';
import {ClientExtensionAction, ClientExtensionSection} from '../../../extension/extension.service';
import {ExtensionElementClass, ExtensionModuleService} from '../../../extension/extension-module.service';
import {ExtensionContextService} from '../../../extension/extension-context.service';
import {TileSectionsComponent} from '../../../extension/tile-sections/tile-sections.component';
import {By} from '@angular/platform-browser';
import {
  ExtensionClientContext,
  UIMediaContentElement,
  UIMediaContentEnvironment,
  UIMediaSectionElement,
  UIMediaSectionEnvironment
} from '../../../../../../common/entities/extension/IClientUIConfig';
import type {Mock} from 'vitest';
import {ExtensionActionUtils} from '../../../../../../common/ExtensionActionUtils';
import {UserRoles} from '../../../../../../common/entities/UserDTO';
import {signal} from '@angular/core';
import {provideIcons} from '@ng-icons/core';
import {appIcons} from '../../../../icons';
import {provideRouter, Router} from '@angular/router';
import {SearchQueryTypes, TextSearch, TextSearchQueryMatchTypes} from '../../../../../../common/entities/SearchQueryDTO';
import {SearchQueryUtils} from '../../../../../../common/SearchQueryUtils';
import {QueryService} from '../../../../model/query.service';
import {ScrollRestorationService} from '../../../../model/scroll-restoration.service';
import {MediaDTO} from '../../../../../../common/entities/MediaDTO';

class MockQueryService {
  getParams(lightbox?: { media?: MediaDTO }): Record<string, string> {
    return lightbox?.media ? {p: lightbox.media.name} : {};
  }

  getLightboxLink(media: MediaDTO): { queryParams: Record<string, string>, state: Record<string, boolean> } {
    return {queryParams: this.getParams({media}), state: {lightboxClosesWithBack: true}};
  }
}

class MockThumbnailManagerService {
  getThumbnail() {
    return {
      Available: true,
      Src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
      Error: false,
      loading: false,
      destroy: vi.fn(),
    };
  }
}

class MockAuthenticationService {
  readonly user = signal<{ role: UserRoles } | null>({role: UserRoles.User});

  canSearch() {
    return false;
  }
}

class MockExtensionService {
  readonly mediaTileActions = signal<ClientExtensionAction[]>([]);
  readonly mediaTileSections = signal<ClientExtensionSection[]>([]);
  readonly mediaTileContentSections = signal<ClientExtensionSection[]>([]);
}

class MockExtensionActionService {
  click = vi.fn(() => Promise.resolve());
}

function makeGridMedia(overrides: Partial<PhotoDTO> = {}): GridMedia {
  const media = {
    name: 'IMG_001.HEIC',
    directory: {name: 'photos', path: '/'},
    metadata: {
      size: {width: 4032, height: 3024},
      creationDate: Date.now(),
      fileSize: 2048000,
    },
    ...overrides,
  } as any;
  return new GridMedia(media, 100, 100, 0);
}

describe('GalleryPhotoComponent - Live Photo badge', () => {
  let fixture: ComponentFixture<GalleryPhotoComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GalleryPhotoComponent],
      providers: [
        provideIcons(appIcons),
        provideRouter([]),
        {provide: ThumbnailManagerService, useClass: MockThumbnailManagerService},
        {provide: AuthenticationService, useClass: MockAuthenticationService},
        {provide: ExtensionService, useClass: MockExtensionService},
        {provide: ExtensionActionService, useClass: MockExtensionActionService},
        {provide: QueryService, useClass: MockQueryService},
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(GalleryPhotoComponent);
  });

  it('should render the LIVE badge for paired Live Photos', () => {
    fixture.componentRef.setInput('gridMedia', makeGridMedia({
      liveVideoPath: 'photos/IMG_001_HEVC.MOV',
    } as any));

    fixture.detectChanges();

    const badge = fixture.nativeElement.querySelector('.live-photo-indicator');
    expect(badge).not.toBeNull();
    expect(badge.textContent.trim()).toBe('LIVE');
  });

  it('should not render the LIVE badge for regular photos', () => {
    fixture.componentRef.setInput('gridMedia', makeGridMedia());

    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('.live-photo-indicator')
    ).toBeNull();
  });
});

// the photos fade in, also the ones seen before on another screen; only browser back and forward show the same photos
// again at once, so they don't flicker
describe('GalleryPhotoComponent - fade in', () => {
  let restoreTarget: number | null;

  beforeEach(async () => {
    restoreTarget = null;
    await TestBed.configureTestingModule({
      imports: [GalleryPhotoComponent],
      providers: [
        provideIcons(appIcons),
        provideRouter([]),
        {provide: ThumbnailManagerService, useClass: MockThumbnailManagerService},
        {provide: AuthenticationService, useClass: MockAuthenticationService},
        {provide: ExtensionService, useClass: MockExtensionService},
        {provide: ExtensionActionService, useClass: MockExtensionActionService},
        {provide: QueryService, useClass: MockQueryService},
        {provide: ScrollRestorationService, useValue: {restoreTarget: (): number | null => restoreTarget}},
      ],
    }).compileComponents();
  });

  const render = (): HTMLImageElement => {
    const fixture = TestBed.createComponent(GalleryPhotoComponent);
    fixture.componentRef.setInput('gridMedia', makeGridMedia());
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('img');
  };

  it('should fade in a photo, also one that was shown before', () => {
    render().dispatchEvent(new Event('load'));

    expect(render().classList).toContain('fade-in');
  });

  it('should not fade in a photo that the grid rendered before', () => {
    const fixture = TestBed.createComponent(GalleryPhotoComponent);
    fixture.componentRef.setInput('gridMedia', makeGridMedia());
    fixture.componentRef.setInput('shownBefore', true);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('img').classList).not.toContain('fade-in');
  });

  it('should not fade in the photos while browser back restores the page', () => {
    restoreTarget = 1500;

    expect(render().classList).not.toContain('fade-in');
  });

  it('should fade in the photos rendered once the user scrolls on after back', () => {
    restoreTarget = 1500;
    render();
    restoreTarget = null;

    expect(render().classList).toContain('fade-in');
  });
});

describe('ExtensionActionUtils.matchesWhen', () => {
  const media = (metadata: Partial<PhotoMetadata>, name = 'IMG_001.jpg'): MediaDTO =>
    makeGridMedia({name, metadata: {size: {width: 4032, height: 3024}, ...metadata}} as any).media;
  const matches = (metadata: Partial<PhotoMetadata>, filters: any[]): boolean =>
    ExtensionActionUtils.matchesWhen({metadata: filters}, media(metadata), UserRoles.User);

  it('should keep the existing comparators working', () => {
    expect(matches({rating: 4}, [{field: 'rating', comparator: '>=', value: 4}])).toBe(true);
    expect(matches({rating: 4}, [{field: 'rating', comparator: '<=', value: 3}])).toBe(false);
    expect(matches({rating: 4}, [{field: 'size.width', comparator: '==', value: 4032}])).toBe(true);
    expect(matches({rating: 4}, [{field: 'size.width', comparator: '==', value: '4032'}])).toBe(true);
    expect(matches({rating: 4}, [{field: 'title', comparator: '==', value: 'x'}])).toBe(false);
  });

  it('should match "contains" on array items', () => {
    const keywords = {keywords: ['holiday', 'favorite']};
    expect(matches(keywords, [{field: 'keywords', comparator: 'contains', value: 'favorite'}])).toBe(true);
    expect(matches(keywords, [{field: 'keywords', comparator: 'contains', value: 'fav'}])).toBe(false);
    expect(matches(keywords, [{field: 'keywords', comparator: '!contains', value: 'favorite'}])).toBe(false);
  });

  it('should match "contains" as a substring on strings, case-sensitive', () => {
    const caption = {caption: 'Summer at the beach'};
    expect(matches(caption, [{field: 'caption', comparator: 'contains', value: 'beach'}])).toBe(true);
    expect(matches(caption, [{field: 'caption', comparator: 'contains', value: 'Beach'}])).toBe(false);
    expect(matches(caption, [{field: 'caption', comparator: '!contains', value: 'snow'}])).toBe(true);
  });

  it('should never match "contains" on other types', () => {
    expect(matches({rating: 4}, [{field: 'rating', comparator: 'contains', value: 4}])).toBe(false);
    expect(matches({rating: 4}, [{field: 'rating', comparator: '!contains', value: 4}])).toBe(true);
  });

  it('should treat a missing field as not containing anything', () => {
    expect(matches({}, [{field: 'keywords', comparator: 'contains', value: 'favorite'}])).toBe(false);
    expect(matches({}, [{field: 'keywords', comparator: '!contains', value: 'favorite'}])).toBe(true);
    expect(matches({}, [{field: 'positionData.city', comparator: '!contains', value: 'Paris'}])).toBe(true);
    expect(matches({}, [{field: 'rating', comparator: '>=', value: 0}])).toBe(false);
  });

  it('should require every filter to match', () => {
    expect(matches({keywords: ['favorite'], rating: 2}, [
      {field: 'keywords', comparator: 'contains', value: 'favorite'},
      {field: 'rating', comparator: '>=', value: 4},
    ])).toBe(false);
  });

  it('should match the media type', () => {
    expect(ExtensionActionUtils.matchesWhen({media: 'photo'}, media({}), UserRoles.User)).toBe(true);
    expect(ExtensionActionUtils.matchesWhen({media: 'video'}, media({}), UserRoles.User)).toBe(false);
    expect(ExtensionActionUtils.matchesWhen({media: 'video'}, media({}, 'clip.mp4'), UserRoles.User)).toBe(true);
    expect(ExtensionActionUtils.matchesWhen({media: 'photo'}, media({}, 'clip.mp4'), UserRoles.User)).toBe(false);
  });

  it('should match the role', () => {
    expect(ExtensionActionUtils.matchesWhen({minRole: UserRoles.User}, media({}), UserRoles.User)).toBe(true);
    expect(ExtensionActionUtils.matchesWhen({minRole: UserRoles.User}, media({}), UserRoles.LimitedGuest)).toBe(false);
    expect(ExtensionActionUtils.matchesWhen({minRole: UserRoles.LimitedGuest}, media({}), undefined)).toBe(false);
    expect(ExtensionActionUtils.matchesWhen(undefined, media({}), undefined)).toBe(true);
  });
});

describe('GalleryPhotoComponent - actions', () => {
  let fixture: ComponentFixture<GalleryPhotoComponent>;
  let extensions: MockExtensionService;
  let extensionActionService: MockExtensionActionService;

  const action = (id: string, extra: Partial<ClientExtensionAction> = {}): ClientExtensionAction => ({
    extensionId: 'ext', id, label: 'Label of ' + id, svgIcon: {items: '<path d="M0 0"/>'},
    target: 'media', placements: {mediaTile: {}}, action: {after: 'none'}, ...extra
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GalleryPhotoComponent],
      providers: [
        provideIcons(appIcons),
        provideRouter([]),
        {provide: ThumbnailManagerService, useClass: MockThumbnailManagerService},
        {provide: AuthenticationService, useClass: MockAuthenticationService},
        {provide: ExtensionService, useClass: MockExtensionService},
        {provide: ExtensionActionService, useClass: MockExtensionActionService},
        {provide: QueryService, useClass: MockQueryService},
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(GalleryPhotoComponent);
    extensions = TestBed.inject(ExtensionService) as unknown as MockExtensionService;
    extensionActionService = TestBed.inject(ExtensionActionService) as unknown as MockExtensionActionService;
    fixture.componentRef.setInput('gridMedia', makeGridMedia({metadata: {size: {width: 4032, height: 3024}, rating: 5}} as any));
  });

  const buttons = (): HTMLElement[] => Array.from(fixture.nativeElement.querySelectorAll('.media-button'));
  const labels = (): (string | null)[] => buttons().map(b => b.getAttribute('aria-label'));

  it('should show the always visible actions first, the others only while hovered', () => {
    extensions.mediaTileActions.set([action('hover'), action('always', {placements: {mediaTile: {show: 'always'}}}), action('hover2')]);
    fixture.detectChanges();
    expect(labels()).toEqual(['Label of always']);

    fixture.componentInstance.mouseOver();
    fixture.detectChanges();
    expect(labels()).toEqual(['Label of always', 'Label of hover', 'Label of hover2']);
    expect(buttons()[0].getAttribute('title')).toBe('Label of always');
    // the viewBox falls back to the default
    expect(buttons()[0].querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 512 512');
  });

  it('should show only the actions whose when matches', () => {
    extensions.mediaTileActions.set([
      action('rated', {placements: {mediaTile: {show: 'always'}}, when: {metadata: [{field: 'rating', comparator: '>=', value: 4}]}}),
      action('unrated', {placements: {mediaTile: {show: 'always'}}, when: {metadata: [{field: 'rating', comparator: '<=', value: 1}]}}),
      action('videos', {placements: {mediaTile: {show: 'always'}}, when: {media: 'video'}}),
      action('admins', {placements: {mediaTile: {show: 'always'}}, when: {minRole: UserRoles.Admin}}),
    ]);
    fixture.detectChanges();
    expect(labels()).toEqual(['Label of rated']);
  });

  it('should run a clickable action with the media', () => {
    extensions.mediaTileActions.set([action('run', {placements: {mediaTile: {show: 'always'}}})]);
    fixture.detectChanges();
    const button = buttons()[0];
    expect(button.tagName).toBe('BUTTON');
    button.click();
    expect(extensionActionService.click).toHaveBeenCalledWith(extensions.mediaTileActions()[0], fixture.componentInstance.gridMedia().media);
  });

  it('should show an indicator that is not a button', () => {
    extensions.mediaTileActions.set([action('indicator', {placements: {mediaTile: {show: 'always'}}, action: undefined})]);
    fixture.detectChanges();
    const indicator = buttons()[0];
    expect(indicator.tagName).toBe('SPAN');
    expect(indicator.classList).toContain('no-click');
    expect(indicator.getAttribute('aria-label')).toBe('Label of indicator');
    indicator.click();
    expect(extensionActionService.click).not.toHaveBeenCalled();
  });
});

describe('GalleryPhotoComponent - sections of extensions', () => {
  let fixture: ComponentFixture<GalleryPhotoComponent>;
  let extensions: MockExtensionService;
  let router: Router;

  // a rating badge with its own button
  class Badge implements UIMediaSectionElement {
    readonly tag = 'tile-test-badge';
    readonly template = '<span class="stars">★★★★</span><button class="rate">Rate</button>';

    onInit(_context: ExtensionClientContext, environment: UIMediaSectionEnvironment): void {
      environment.root.querySelector('.rate')!.addEventListener('click', () => undefined);
    }
  }

  const section = (id: string, show: 'hover' | 'always'): ClientExtensionSection => ({
    extensionId: 'ext', id, key: 'ext/' + id, element: 'client/badge.mjs', placements: {mediaTile: {show}}
  });
  const layer = (): HTMLElement | null => fixture.nativeElement.querySelector('app-extension-tile-sections');
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GalleryPhotoComponent],
      providers: [
        provideIcons(appIcons),
        provideRouter([]),
        {provide: ThumbnailManagerService, useClass: MockThumbnailManagerService},
        {provide: AuthenticationService, useClass: MockAuthenticationService},
        {provide: ExtensionService, useClass: MockExtensionService},
        {provide: ExtensionActionService, useClass: MockExtensionActionService},
        {provide: QueryService, useClass: MockQueryService},
        {provide: ExtensionModuleService, useValue: {getElement: () => Promise.resolve(Badge as unknown as ExtensionElementClass)}},
        {provide: ExtensionContextService, useValue: {create: (extensionId: string) => ({extensionId} as ExtensionClientContext)}}
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(GalleryPhotoComponent);
    extensions = TestBed.inject(ExtensionService) as unknown as MockExtensionService;
    router = TestBed.inject(Router);
    fixture.componentRef.setInput('gridMedia', makeGridMedia());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should add no layer without sections on the tiles', async () => {
    await settle();
    expect(layer()).toBeNull();
  });

  it('should put the layer over the photo, below the buttons and indicators of the tile', async () => {
    extensions.mediaTileSections.set([section('badge', 'always')]);
    await settle();
    const tile: HTMLElement = fixture.nativeElement.querySelector('.photo-container');
    expect(layer()!.parentElement).toBe(tile);
    // after the photo's link, so it is over the photo, and before the rest of the tile, so that is over it
    expect(layer()!.previousElementSibling!.classList).toContain('photo-link');
    expect(fixture.nativeElement.querySelector('tile-test-badge')).not.toBeNull();
  });

  it('should tell the layer while the tile is hovered or has the focus, until shortly after it left', async () => {
    vi.useFakeTimers();
    extensions.mediaTileSections.set([section('preview', 'hover')]);
    fixture.detectChanges();
    const sections = (): TileSectionsComponent => fixture.debugElement.query(By.directive(TileSectionsComponent)).componentInstance;
    expect(sections().hovered()).toBe(false);

    fixture.nativeElement.querySelector('.photo-container').dispatchEvent(new FocusEvent('focusin'));
    fixture.detectChanges();
    expect(sections().hovered()).toBe(true);

    fixture.nativeElement.querySelector('.photo-container').dispatchEvent(new FocusEvent('focusout'));
    await vi.advanceTimersByTimeAsync(500);
    fixture.detectChanges();
    expect(sections().hovered()).toBe(false);
  });

  it('should open the photo on a click through the layer, but not on a click on its own button', async () => {
    extensions.mediaTileSections.set([section('badge', 'always')]);
    await settle();
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    // the layer lets the clicks through to the photo's link (jsdom has no hit testing: the browser tests check the real click)
    expect(getComputedStyle(layer()!).pointerEvents).toBe('none');
    fixture.nativeElement.querySelector('a.photo-link').click();
    expect(navigate).toHaveBeenCalledTimes(1);

    // the layer is not in the link: a click on the element's button is its own
    const rate: HTMLButtonElement = fixture.nativeElement.querySelector('tile-test-badge').shadowRoot.querySelector('.rate');
    rate.click();
    expect(navigate).toHaveBeenCalledTimes(1);
  });
});

// an extension shows the media in the place of the thumbnail (placements.mediaTileContent)
describe('GalleryPhotoComponent - extension content', () => {
  let fixture: ComponentFixture<GalleryPhotoComponent>;
  let extensions: MockExtensionService;
  let router: Router;
  let environments: UIMediaContentEnvironment[];
  let destroyed: number;
  // the thumbnail the tile asked for: loaded right away, or only on load() (lazy)
  let thumbnail: { Available: boolean, Src: string, Error: boolean, Loading: boolean, lazy: boolean, load: Mock, destroy: Mock };

  class Preview implements UIMediaContentElement {
    readonly tag = 'tile-test-preview';
    readonly template = '<canvas></canvas>';

    onInit(_context: ExtensionClientContext, environment: UIMediaContentEnvironment): void {
      environments.push(environment);
    }

    onDestroy(): void {
      destroyed++;
    }
  }

  const section = (on: 'always' | 'error', extra: Partial<ClientExtensionSection> = {}): ClientExtensionSection => ({
    extensionId: 'ext', id: 'preview', key: 'ext/preview', element: 'client/preview.mjs', placements: {mediaTileContent: {on}}, ...extra
  });
  const makeThumbnail = (lazy: boolean, error = false): typeof thumbnail => thumbnail = {
    Available: !lazy && !error, Src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', Error: error, Loading: false, lazy, load: vi.fn(), destroy: vi.fn()
  };
  let thumbnailError: boolean;
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  };
  const preview = (): HTMLElement | null => fixture.nativeElement.querySelector('a.photo-link app-extension-media-content tile-test-preview');
  const img = (): HTMLImageElement | null => fixture.nativeElement.querySelector('a.photo-link img');

  beforeEach(async () => {
    environments = [];
    destroyed = 0;
    thumbnailError = false;
    await TestBed.configureTestingModule({
      imports: [GalleryPhotoComponent],
      providers: [
        provideIcons(appIcons),
        provideRouter([]),
        {provide: ThumbnailManagerService, useValue: {
          getThumbnail: () => makeThumbnail(false, thumbnailError),
          getLazyThumbnail: () => makeThumbnail(true)
        }},
        {provide: AuthenticationService, useClass: MockAuthenticationService},
        {provide: ExtensionService, useClass: MockExtensionService},
        {provide: ExtensionActionService, useClass: MockExtensionActionService},
        {provide: QueryService, useClass: MockQueryService},
        {provide: ExtensionModuleService, useValue: {getElement: () => Promise.resolve(Preview as unknown as ExtensionElementClass)}},
        {provide: ExtensionContextService, useValue: {create: (extensionId: string) => ({extensionId} as ExtensionClientContext)}}
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(GalleryPhotoComponent);
    extensions = TestBed.inject(ExtensionService) as unknown as MockExtensionService;
    router = TestBed.inject(Router);
    fixture.componentRef.setInput('gridMedia', makeGridMedia());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should show the thumbnail without content elements', async () => {
    await settle();
    expect(thumbnail.lazy).toBe(false);
    expect(img()).not.toBeNull();
    expect(preview()).toBeNull();
  });

  it('should show an always element instead of the thumbnail, without loading it, and open the photo on a click', async () => {
    extensions.mediaTileContentSections.set([section('always')]);
    await settle();
    expect(thumbnail.lazy).toBe(true);
    expect(thumbnail.load).not.toHaveBeenCalled();
    expect(img()).toBeNull();
    expect(preview()).not.toBeNull();
    expect(environments.map(e => e.place)).toEqual(['mediaTileContent']);

    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    preview()!.click();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('should load the thumbnail once the always element gives up', async () => {
    extensions.mediaTileContentSections.set([section('always')]);
    await settle();
    environments[0].giveUp();
    await settle();

    expect(destroyed).toBe(1);
    expect(preview()).toBeNull();
    expect(thumbnail.load).toHaveBeenCalledTimes(1);
  });

  it('should show an error element if the thumbnail can\'t be made', async () => {
    thumbnailError = true;
    extensions.mediaTileContentSections.set([section('error')]);
    await settle();
    expect(thumbnail.lazy).toBe(false);
    expect(preview()).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-gallery-grid-photo-loading')).toBeNull();
  });

  it('should show no element whose when doesn\'t match the media', async () => {
    extensions.mediaTileContentSections.set([section('always', {when: {fileExtensions: ['mkv']}})]);
    await settle();
    expect(thumbnail.lazy).toBe(false);
    expect(preview()).toBeNull();
  });
});

describe('GalleryPhotoComponent - search links', () => {
  let fixture: ComponentFixture<GalleryPhotoComponent>;
  let router: Router;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GalleryPhotoComponent],
      providers: [
        provideIcons(appIcons),
        provideRouter([]),
        {provide: ThumbnailManagerService, useClass: MockThumbnailManagerService},
        {provide: AuthenticationService, useValue: {canSearch: (): boolean => true, user: signal(null)}},
        {provide: ExtensionService, useClass: MockExtensionService},
        {provide: ExtensionActionService, useClass: MockExtensionActionService},
        {provide: QueryService, useClass: MockQueryService},
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(GalleryPhotoComponent);
    router = TestBed.inject(Router);
  });

  const searchHref = (value: string, type: SearchQueryTypes): string =>
    router.serializeUrl(router.createUrlTree(['/search', SearchQueryUtils.urlify({
      type,
      matchType: TextSearchQueryMatchTypes.exact_match,
      value
    } as TextSearch)]));

  const showInfo = (metadata: Partial<PhotoMetadata>): string[] => {
    fixture.componentRef.setInput('gridMedia', makeGridMedia({metadata: {size: {width: 4032, height: 3024}, ...metadata}} as any));
    fixture.componentInstance.infoBarVisible.set(true);
    fixture.detectChanges();
    return Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('.info a'))
      .map((a: HTMLAnchorElement) => a.getAttribute('href')!);
  };

  it('should link the place, the persons and the keywords to their search', () => {
    const hrefs = showInfo({
      positionData: {city: 'Székesfehérvár', country: 'Magyarország'},
      faces: [{name: 'Árvíztűrő Péter'}, {name: 'Árvíztűrő Péter'}],
      keywords: ['Balaton nyár', 'tükörfúrógép (2)']
    } as any);
    expect(hrefs).toEqual([
      searchHref('Székesfehérvár', SearchQueryTypes.position),
      searchHref('Árvíztűrő Péter', SearchQueryTypes.person),
      searchHref('Balaton nyár', SearchQueryTypes.keyword),
      searchHref('tükörfúrógép (2)', SearchQueryTypes.keyword),
    ]);
    expect(fixture.nativeElement.querySelector('.photo-position a').textContent).toBe('Székesfehérvár');
  });

  // #1254: Tab reaches the photo, Enter opens it in the lightbox (a link also opens in a new tab)
  it('should link the photo to the lightbox, so the keyboard can open it', () => {
    fixture.componentRef.setInput('gridMedia', makeGridMedia({name: 'Árvíztűrő.jpg'} as any));
    fixture.detectChanges();

    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('a.photo-link');
    expect(link.querySelector('img')).not.toBeNull();
    expect(link.getAttribute('href')).toBe(router.serializeUrl(router.createUrlTree([], {queryParams: {p: 'Árvíztűrő.jpg'}})));
  });

  it('should follow a new media', () => {
    showInfo({keywords: ['Balaton nyár']});
    expect(showInfo({keywords: ['Tihany'], caption: 'Őszi kirándulás'})).toEqual([
      searchHref('Tihany', SearchQueryTypes.keyword),
    ]);
  });
});
