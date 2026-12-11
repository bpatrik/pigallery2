import {ComponentFixture, TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {NgIconsModule} from '@ng-icons/core';
import {ionCalendarOutline, ionImageOutline, ionVideocamOutline} from '@ng-icons/ionicons';
import {ExtensionService} from '../../../extension/extension.service';
import type {ClientExtensionAction} from '../../../extension/extension.service';
import {UserRoles} from '../../../../../../common/entities/UserDTO';

import {INFO_PANEL_ROWS, InfoPanelLightboxComponent} from './info-panel.lightbox.gallery.component';
import {QueryService} from '../../../../model/query.service';
import {MapService} from '../../map/map.service';
import {AuthenticationService} from '../../../../model/network/authentication.service';
import {ThemeService} from '../../../../model/theme.service';
import {ContentLoaderService} from '../../contentLoader.service';
import {MediaDTO} from '../../../../../../common/entities/MediaDTO';
import {provideRouter} from '@angular/router';
import {provideIcons} from '@ng-icons/core';
import {appIcons} from '../../../../icons';
import {Config} from '../../../../../../common/config/public/Config';
import {SearchQueryUtils} from '../../../../../../common/SearchQueryUtils';
import {SearchQueryDTO, SearchQueryTypes, TextSearch, TextSearchQueryMatchTypes} from '../../../../../../common/entities/SearchQueryDTO';

class MockQueryService {
  getParams() {
    return {};
  }
}

class MockMapService {
  get MapLayer() {
    return {url: ''};
  }

  get DarkMapLayer() {
    return {url: ''};
  }

  readonly ShortAttributions = '';
}

// the actions of extensions: none unless a test sets them
class MockExtensionService {
  readonly mediaTileActions = signal<ClientExtensionAction[]>([]);
  readonly lightboxActions = signal<ClientExtensionAction[]>([]);
  readonly infoPanelActions = signal<ClientExtensionAction[]>([]);
}

class MockAuthenticationService {
  readonly user = signal<{ role: UserRoles } | null>({role: UserRoles.Admin});
  canSearch() {
    return false;
  }
}

class MockThemeService {
  readonly darkMode = signal(false);
}

class MockContentLoaderService {
  isSearchResult() {
    return false;
  }
}

function makePhoto(overrides: any = {}): MediaDTO {
  return {
    name: 'IMG_7936.HEIC',
    directory: {name: 'vacation', path: '/photos'},
    metadata: {
      size: {width: 4032, height: 3024},
      creationDate: Date.now(),
      fileSize: 2048000,
    },
    ...overrides,
  } as MediaDTO;
}

describe('InfoPanelLightboxComponent - Live Photo', () => {
  let component: InfoPanelLightboxComponent;
  let fixture: ComponentFixture<InfoPanelLightboxComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        InfoPanelLightboxComponent,
        NgIconsModule.withIcons({
          ionImageOutline,
          ionVideocamOutline,
          ionCalendarOutline,
        }),
      ],
      providers: [
        {provide: QueryService, useClass: MockQueryService},
        {provide: MapService, useClass: MockMapService},
        {provide: AuthenticationService, useClass: MockAuthenticationService},
        {provide: ExtensionService, useClass: MockExtensionService},
        {provide: ThemeService, useClass: MockThemeService},
        {provide: ContentLoaderService, useClass: MockContentLoaderService},
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(InfoPanelLightboxComponent);
    component = fixture.componentInstance;
  });

  it('should show companion video row when media is a Live Photo', () => {
    fixture.componentRef.setInput('media', makePhoto({
      liveVideoPath: 'vacation/IMG_7936_HEVC.MOV',
      liveVideoInfo: {
        name: 'IMG_7936_HEVC.MOV',
        size: {width: 1920, height: 1080},
        fileSize: 4500000,
        duration: 3000,
      },
    }));
    fixture.detectChanges();

    const rows = fixture.nativeElement.querySelectorAll('.row');
    const videoRow = Array.from<HTMLElement>(rows).find(
      (r: HTMLElement) => r.querySelector('ng-icon[name="ionVideocamOutline"]')
    ) as HTMLElement;
    expect(videoRow).toBeTruthy();
    expect(videoRow.textContent).toContain('IMG_7936_HEVC.MOV');
    expect(videoRow.textContent).toContain('1920');
    expect(videoRow.textContent).toContain('1080');
  });

  it('should not show companion video row for regular photos', () => {
    fixture.componentRef.setInput('media', makePhoto());
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    // Should not have a videocam icon in the file info area
    // (videocam may appear in other sections for regular videos)
    const fileInfoRows = el.querySelectorAll<HTMLElement>('.row[title="File information and properties"], .row[title="Companion video"]');
    let hasCompanionRow = false;
    fileInfoRows.forEach((row: HTMLElement) => {
      if (row.getAttribute('title') === 'Companion video') {
        hasCompanionRow = true;
      }
    });
    expect(hasCompanionRow).toBe(false);
  });

  it('isLivePhoto() should return true when liveVideoPath is set', () => {
    fixture.componentRef.setInput('media', makePhoto({
      liveVideoPath: 'vacation/IMG_7936_HEVC.MOV',
    }));
    expect(component.isLivePhoto()).toBe(true);
  });

  it('isLivePhoto() should return false for regular photos', () => {
    fixture.componentRef.setInput('media', makePhoto());
    expect(component.isLivePhoto()).toBe(false);
  });
});

// CUJ 17: the info panel shows non-ASCII metadata as it is, and its search links find it
describe('InfoPanelLightboxComponent - non-ASCII metadata', () => {
  let fixture: ComponentFixture<InfoPanelLightboxComponent>;
  let el: HTMLElement;

  const photo = makePhoto({
    name: 'Árvíztűrő tükörfúrógép 東京.jpg',
    metadata: {
      size: {width: 4032, height: 3024},
      creationDate: Date.UTC(2015, 5, 12),
      fileSize: 2048000,
      title: 'Café in Zürich',
      caption: 'Crème brûlée – 東京タワー, Kraków',
      keywords: ['Árvíztűrő', '桜', 'Zürich'],
      faces: [
        {name: 'Zoë Brontë', box: {left: 0, top: 0, width: 1, height: 1}},
        {name: '山田太郎', box: {left: 0, top: 0, width: 1, height: 1}},
        // the same person twice: listed once
        {name: 'Zoë Brontë', box: {left: 0, top: 0, width: 1, height: 1}},
      ],
      positionData: {
        city: 'Kraków',
        state: '東京都',
        country: 'Curaçao',
        GPSData: {latitude: 35.6586, longitude: 139.7454},
      },
    },
  });

  beforeEach(async () => {
    // the leaflet map needs a layout, which jsdom lacks; the marker is checked on markerLayer
    Config.Map.enabled = false;
    await TestBed.configureTestingModule({
      imports: [InfoPanelLightboxComponent],
      providers: [
        provideIcons(appIcons),
        provideRouter([]),
        {provide: QueryService, useValue: {params: signal({}), getParams: (): Record<string, string> => ({})}},
        {provide: MapService, useClass: MockMapService},
        {provide: AuthenticationService, useValue: {canSearch: (): boolean => true, user: signal({role: UserRoles.Admin})}},
        {provide: ExtensionService, useClass: MockExtensionService},
        {provide: ThemeService, useClass: MockThemeService},
        {provide: ContentLoaderService, useClass: MockContentLoaderService},
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(InfoPanelLightboxComponent);
    fixture.componentRef.setInput('media', photo);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => {
    Config.load();
  });

  const text = (e: Element | null): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const queryOf = (a: Element): SearchQueryDTO =>
    SearchQueryUtils.parseURLifiedQuery(decodeURIComponent(a.getAttribute('href')!.substring('/search/'.length)))!;

  it('should show the name, the title and the caption', () => {
    expect(text(el.querySelector('[title="Filename"]'))).toBe('Árvíztűrő tükörfúrógép 東京.jpg');
    expect(text(el.querySelector('h4'))).toBe('Café in Zürich');
    expect(text(el.querySelector('.caption-body'))).toBe('Crème brûlée – 東京タワー, Kraków');
  });

  it('should list the persons once and the keywords, each linked to its search', () => {
    const links = [...el.querySelectorAll('.keywords a')];
    expect(links.map(text)).toEqual(['Zoë Brontë', '山田太郎', '#Árvíztűrő', '#桜', '#Zürich']);
    expect(links.map(a => queryOf(a))).toEqual([
      {type: SearchQueryTypes.person, matchType: TextSearchQueryMatchTypes.exact_match, value: 'Zoë Brontë'},
      {type: SearchQueryTypes.person, matchType: TextSearchQueryMatchTypes.exact_match, value: '山田太郎'},
      {type: SearchQueryTypes.keyword, matchType: TextSearchQueryMatchTypes.exact_match, value: 'Árvíztűrő'},
      {type: SearchQueryTypes.keyword, matchType: TextSearchQueryMatchTypes.exact_match, value: '桜'},
      {type: SearchQueryTypes.keyword, matchType: TextSearchQueryMatchTypes.exact_match, value: 'Zürich'},
    ]);
  });

  it('should link every part of the place to its search', () => {
    const links = [...el.querySelectorAll('[title="Click location parts to search for media from the same area"] a')];
    expect(links.map(text)).toEqual(['Kraków', '東京都', 'Curaçao']);
    expect(links.map(a => (queryOf(a) as TextSearch).value)).toEqual(['Kraków', '東京都', 'Curaçao']);
    expect(links.map(a => queryOf(a).type)).toEqual([SearchQueryTypes.position, SearchQueryTypes.position, SearchQueryTypes.position]);
  });

  it('should show the GPS position', () => {
    expect(text(el.querySelector('[title="Click GPS coordinates to search for nearby media"]'))).toMatch(/^35\.\d+, 139\.\d+$/);
    const marker = fixture.componentInstance.markerLayer();
    expect(marker.map(m => m.getLatLng())).toEqual([expect.objectContaining({lat: 35.6586, lng: 139.7454})]);
  });
});

describe('InfoPanelLightboxComponent - rows', () => {
  let fixture: ComponentFixture<InfoPanelLightboxComponent>;
  let isSearchResult: boolean;

  const shownRows = (): string[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('[data-info-row]')).map(r => r.dataset['infoRow']!);
  const setMedia = (media: MediaDTO): void => {
    fixture.componentRef.setInput('media', media);
    fixture.detectChanges();
  };
  const full = makePhoto({
    liveVideoPath: 'vacation/IMG_7936_HEVC.MOV',
    liveVideoInfo: {name: 'IMG_7936_HEVC.MOV'},
    metadata: {
      size: {width: 4032, height: 3024},
      creationDate: Date.UTC(2015, 5, 12),
      fileSize: 2048000,
      title: 'Lake',
      bitRate: 1000,
      duration: 3000,
      cameraData: {model: 'Camera X', ISO: 100},
      rating: 4,
      keywords: ['lake'],
      positionData: {city: 'Zürich'}
    }
  });

  beforeEach(async () => {
    isSearchResult = false;
    // the leaflet map needs a layout, which jsdom lacks
    Config.Map.enabled = false;
    await TestBed.configureTestingModule({
      imports: [InfoPanelLightboxComponent],
      providers: [
        provideIcons(appIcons),
        provideRouter([]),
        {provide: QueryService, useValue: {params: signal({}), getParams: (): Record<string, string> => ({})}},
        {provide: MapService, useClass: MockMapService},
        {provide: AuthenticationService, useClass: MockAuthenticationService},
        {provide: ExtensionService, useClass: MockExtensionService},
        {provide: ThemeService, useClass: MockThemeService},
        {provide: ContentLoaderService, useValue: {isSearchResult: (): boolean => isSearchResult}},
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(InfoPanelLightboxComponent);
  });

  afterEach(() => {
    Config.load();
  });

  it('should show every row in its order when the media has all data, the folder only in a search', () => {
    setMedia(full);
    expect(shownRows()).toEqual(['title', 'file', 'livePhoto', 'date', 'video', 'camera', 'rating', 'keywords', 'location', 'map']);

    isSearchResult = true;
    fixture = TestBed.createComponent(InfoPanelLightboxComponent);
    setMedia(full);
    expect(shownRows()).toEqual(INFO_PANEL_ROWS);
  });

  it('should show only the file and the space of the map without data', () => {
    setMedia(makePhoto({metadata: {size: {width: 1, height: 1}}}));
    expect(shownRows()).toEqual(['file', 'map']);
  });

  it('should follow the media', () => {
    setMedia(full);
    setMedia(makePhoto());
    expect(shownRows()).toEqual(['file', 'date', 'map']);
  });
});

describe('InfoPanelLightboxComponent - actions of extensions', () => {
  let fixture: ComponentFixture<InfoPanelLightboxComponent>;
  let extensions: MockExtensionService;
  let auth: MockAuthenticationService;

  const action = (id: string, extra: Partial<ClientExtensionAction> = {}): ClientExtensionAction => ({
    extensionId: 'ext', id, label: 'Label of ' + id, svgIcon: {items: '<path d="M0 0"/>'},
    target: 'media', placements: {infoPanel: {}}, action: {after: 'none'}, ...extra
  });
  const rows = (): HTMLElement[] => Array.from(fixture.nativeElement.querySelectorAll('.extension-actions .extension-action'));
  const setMedia = (media: MediaDTO): void => {
    fixture.componentRef.setInput('media', media);
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [InfoPanelLightboxComponent, NgIconsModule.withIcons({ionImageOutline, ionVideocamOutline, ionCalendarOutline})],
      providers: [
        {provide: QueryService, useClass: MockQueryService},
        {provide: MapService, useClass: MockMapService},
        {provide: AuthenticationService, useClass: MockAuthenticationService},
        {provide: ExtensionService, useClass: MockExtensionService},
        {provide: ThemeService, useClass: MockThemeService},
        {provide: ContentLoaderService, useClass: MockContentLoaderService},
      ],
    }).compileComponents();
    extensions = TestBed.inject(ExtensionService) as unknown as MockExtensionService;
    auth = TestBed.inject(AuthenticationService) as unknown as MockAuthenticationService;
    extensions.infoPanelActions.set([
      action('everywhere'),
      action('rated', {when: {metadata: [{field: 'rating', comparator: '>=', value: 4}]}}),
      action('for-admins', {when: {minRole: UserRoles.Admin}}),
      action('indicator', {action: undefined})
    ]);
    fixture = TestBed.createComponent(InfoPanelLightboxComponent);
    setMedia(makePhoto());
  });

  it('should show the matching ones as buttons with their labels', () => {
    expect(rows().map(r => [r.tagName, r.textContent!.trim()])).toEqual([
      ['BUTTON', 'Label of everywhere'],
      ['BUTTON', 'Label of for-admins'],
      // an indicator is not clickable
      ['SPAN', 'Label of indicator']
    ]);
  });

  it('should check `when` again for another media and role', () => {
    setMedia(makePhoto({name: 'rated.jpg', metadata: {size: {width: 1, height: 1}, creationDate: 0, fileSize: 1, rating: 5}}));
    expect(rows().map(r => r.textContent!.trim())).toContain('Label of rated');

    auth.user.set({role: UserRoles.User});
    fixture.detectChanges();
    expect(rows().map(r => r.textContent!.trim())).not.toContain('Label of for-admins');
  });

  it('should send the clicked action', () => {
    const clicked = vi.fn();
    fixture.componentInstance.extensionAction.subscribe(clicked);
    rows()[0].click();
    expect(clicked).toHaveBeenCalledWith(extensions.infoPanelActions()[0]);
  });

  it('should show nothing without actions', () => {
    extensions.infoPanelActions.set([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.extension-actions')).toBeNull();
  });
});
