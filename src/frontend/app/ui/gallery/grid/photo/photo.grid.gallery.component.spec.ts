import {ComponentFixture, TestBed} from '@angular/core/testing';

import {GalleryPhotoComponent} from './photo.grid.gallery.component';
import {GridMedia} from '../GridMedia';
import {PhotoDTO, PhotoMetadata} from '../../../../../../common/entities/PhotoDTO';
import {ThumbnailManagerService} from '../../thumbnailManager.service';
import {AuthenticationService} from '../../../../model/network/authentication.service';
import {ExtensionService} from '../../../extension/extension.service';
import {ExtensionActionService} from '../../../extension/extension-action.service';
import {ClientExtensionAction} from '../../../extension/extension.service';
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
