import {NavigationLinkTypes, ThemeModes} from '../../../../common/config/Enums';
import '../../../../common/config/public/Config';
import {TestBed} from '@angular/core/testing';
import {NO_ERRORS_SCHEMA, signal} from '@angular/core';
import {provideRouter} from '@angular/router';
import {FrameComponent} from './frame.component';
import {AuthenticationService} from '../../model/network/authentication.service';
import {NotificationService} from '../../model/notification.service';
import {QueryService} from '../../model/query.service';
import {NavigationService} from '../../model/navigation.service';
import {ClientExtensionPage, ExtensionService} from '../extension/extension.service';
import {ThemeService} from '../../model/theme.service';
import {GalleryService} from '../gallery/gallery.service';
import {UploaderService} from '../gallery/uploader/uploader.service';
import {DeviceHelper} from '../../model/device.helper';
import {Config} from '../../../../common/config/public/Config';
import {NavigationLinkConfig} from '../../../../common/config/public/ClientConfig';
import {SearchQueryTypes, TextSearch, TextSearchQueryMatchTypes} from '../../../../common/entities/SearchQueryDTO';
import {SearchQueryUtils} from '../../../../common/SearchQueryUtils';
import {UserDTO, UserRoles} from '../../../../common/entities/UserDTO';
import {GallerySearchComponent} from '../gallery/search/search.gallery.component';
import {GalleryShareComponent} from '../gallery/share/share.gallery.component';
import {LanguageComponent} from '../language/language.component';
import {NgIconComponent} from '@ng-icons/core';
import {NetworkService} from '../../model/network/network.service';
import {ToastService} from '../toast/toast.service';
import {PageHelper} from '../../model/page.helper';
import {PageScrollService} from '../../model/page-scroll.service';
import {NotificationType} from '../../../../common/entities/NotificationDTO';

describe('FrameComponent', () => {
  let component: FrameComponent;
  let url: ReturnType<typeof signal<string>>;
  let originalLinks: NavigationLinkConfig[];
  const extensionPages = signal<ClientExtensionPage[]>([]);

  const searchQuery = {
    type: SearchQueryTypes.keyword,
    matchType: TextSearchQueryMatchTypes.exact_match,
    value: 'Summer at the lake'
  } as TextSearch;

  // the active state of every navbar link, by its name
  const activeLinks = (): Record<string, boolean> =>
    Object.fromEntries(component.navbarLinkItems().map((i) => [i.link.name, i.active]));

  beforeEach(() => {
    originalLinks = Config.Gallery.NavBar.links;
    Config.Gallery.NavBar.links = [
      new NavigationLinkConfig(NavigationLinkTypes.gallery, 'gallery'),
      new NavigationLinkConfig(NavigationLinkTypes.albums, 'albums'),
      new NavigationLinkConfig(NavigationLinkTypes.faces, 'faces'),
      new NavigationLinkConfig(NavigationLinkTypes.search, 'Lake', searchQuery),
      new NavigationLinkConfig(NavigationLinkTypes.url, 'Árvíztűrő', undefined, '/gallery/Árvíztűrő'),
    ];
    // the constructor asks for it; it needs window.matchMedia, which jsdom lacks
    vi.spyOn(DeviceHelper, 'isTouchDevice').mockReturnValue(false);
    url = signal('/');
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AuthenticationService, useValue: {
            user: signal<UserDTO>({name: 'admin', role: UserRoles.Admin} as UserDTO),
            isAdmin: signal(true),
            isAuthorized: (): boolean => true // an admin
          }
        },
        {provide: NotificationService, useValue: {}},
        {provide: QueryService, useValue: {}},
        {provide: NavigationService, useValue: {url}},
        {
          provide: ExtensionService, useValue: {
            findPage: (e: string, p: string) => extensionPages().find(x => x.extensionId === e && x.id === p)
          }
        },
        {provide: ThemeService, useValue: {}},
        {provide: GalleryService, useValue: {}},
        {provide: UploaderService, useValue: {}},
      ]
    });
    // only the component logic is tested here
    TestBed.overrideComponent(FrameComponent, {set: {template: '', imports: []}});
    component = TestBed.createComponent(FrameComponent).componentInstance;
  });

  afterEach(() => {
    Config.Gallery.NavBar.links = originalLinks;
    vi.restoreAllMocks();
  });

  describe('hiding the navbar', () => {
    let pageScroll: PageScrollService;
    let scrollY: number;
    const scroll = (y: number): void => {
      scrollY = y;
      component.onScroll();
    };
    const hidden = (): boolean => !component.navbarKeepTop && component.shouldHideNavbar;

    beforeEach(() => {
      pageScroll = TestBed.inject(PageScrollService);
      scrollY = 0;
      vi.spyOn(PageHelper, 'ScrollY', 'get').mockImplementation(() => scrollY);
      (component as unknown as { navContainer: () => unknown }).navContainer = () => ({nativeElement: {offsetHeight: 56}});
      scroll(5000);
      scroll(10000);
    });

    it('should hide it on a scroll down and show it on a scroll up', () => {
      expect(hidden()).toBe(true);
      scroll(10000 - window.innerHeight);
      expect(hidden()).toBe(false);
    });

    it('should keep it hidden while the scroll handle is dragged up, and after it', () => {
      pageScroll.handleDragged = true;
      scroll(5000);
      expect(hidden()).toBe(true);
      pageScroll.handleDragged = false;
      scroll(4990);
      expect(hidden(), 'only a small scroll after the drag').toBe(true);
      scroll(4990 - window.innerHeight);
      expect(hidden(), 'a scroll up').toBe(false);
    });

    it('should hide it when the handle is dragged while it is shown', () => {
      scroll(10000 - window.innerHeight);
      pageScroll.handleDragged = true;
      scroll(5000);
      expect(hidden()).toBe(true);
    });

    it('should show it at the top of the page, also while the handle is dragged', () => {
      pageScroll.handleDragged = true;
      scroll(0);
      expect(hidden()).toBe(false);
    });

    it('should ignore the scrolls that keep the photos on the screen', () => {
      pageScroll.shifted(-5000);
      scroll(5010); // the user scrolled 10px down
      expect(hidden()).toBe(true);
    });
  });

  it('should mark the link of the current page active and follow the url', () => {
    url.set('/albums');
    expect(activeLinks()).toEqual({gallery: false, albums: true, faces: false, Lake: false, Árvíztűrő: false});

    url.set('/gallery/Holiday/Autumn trip');
    expect(activeLinks()).toEqual({gallery: true, albums: false, faces: false, Lake: false, Árvíztűrő: false});
  });

  // the custom link has an accented name and url: non-ASCII urls must be matched too
  it('should mark a custom url link active by its prefix', () => {
    url.set('/gallery/Árvíztűrő/Tükörfúrógép');
    expect(activeLinks()).toEqual({gallery: true, albums: false, faces: false, Lake: false, Árvíztűrő: true});
  });

  it('should link and mark the search link active only for its own search', () => {
    const searchUrl = SearchQueryUtils.urlify(searchQuery);
    expect(component.navbarLinkItems().find((i) => i.link.name === 'Lake')!.searchUrl).toBe(searchUrl);

    // it compares the full (not the urlified) query of the url
    url.set('/search/' + encodeURIComponent(JSON.stringify(searchQuery)));
    expect(activeLinks()['Lake']).toBe(true);

    url.set('/search/' + encodeURIComponent(JSON.stringify({...searchQuery, value: 'Mountains'})));
    expect(activeLinks()['Lake']).toBe(false);
  });

  describe('tabs of extension pages', () => {
    const EXT = 'Árvíz (tűrő)';
    const link = (pageId: string, name?: string): NavigationLinkConfig =>
      new NavigationLinkConfig(NavigationLinkTypes.extensionPage, name, undefined, undefined, EXT, pageId);
    const page = (id: string, name: string): ClientExtensionPage => ({id, name, extensionId: EXT, key: EXT + '/' + id} as ClientExtensionPage);
    const tabs = () => component.navbarLinkItems().filter(i => i.link.type === NavigationLinkTypes.extensionPage);
    const create = (...links: NavigationLinkConfig[]): void => {
      Config.Gallery.NavBar.links = links;
      component = TestBed.createComponent(FrameComponent).componentInstance;
    };

    afterEach(() => extensionPages.set([]));

    it('should have the own name of the page until the admin sets one', () => {
      extensionPages.set([page('timeline', 'Idővonal'), page('map', '')]);
      create(link('timeline'), link('timeline', 'My years'), link('timeline', ''), link('map'));
      expect(tabs().map(i => i.extensionPage?.name)).toEqual(['Idővonal', 'My years', 'Idővonal', 'map']);
      expect(tabs()[0].extensionPage!.route).toEqual(['/ext', EXT, 'timeline']);
    });

    it('should only show while the user may open the page, e.g. after a login and a logout', () => {
      create(link('timeline', 'Years'));
      expect(tabs().map(i => i.extensionPage)).toEqual([undefined]);
      extensionPages.set([page('timeline', '')]);
      expect(tabs()[0].extensionPage).toBeDefined();
      extensionPages.set([]);
      expect(tabs()[0].extensionPage).toBeUndefined();
    });

    it('should be active only on its own page', () => {
      extensionPages.set([page('time', ''), page('timeline', '')]);
      create(link('time'), link('timeline'));
      // as the router writes the url
      url.set('/ext/%C3%81rv%C3%ADz%20%28t%C5%B1r%C5%91%29/timeline?year=2024');
      expect(tabs().map(i => i.active)).toEqual([false, true]);
      url.set('/gallery');
      expect(tabs().map(i => i.active)).toEqual([false, false]);
    });
  });
});

describe('FrameComponent template', () => {
  let pages: Record<string, Partial<ClientExtensionPage>>;

  beforeEach(() => {
    pages = {};
    // the constructor asks for it; it needs window.matchMedia, which jsdom lacks
    vi.spyOn(DeviceHelper, 'isTouchDevice').mockReturnValue(false);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthenticationService, useValue: {
            user: signal<UserDTO>({name: 'admin', role: UserRoles.Admin} as UserDTO),
            isAdmin: signal(true),
            isAuthorized: (): boolean => true // an admin
          }
        },
        {provide: NotificationService, useValue: {numberOfNotifications: signal(0)}},
        {provide: QueryService, useValue: {params: signal({})}},
        {provide: NavigationService, useValue: {url: signal('/gallery')}},
        {provide: ExtensionService, useValue: {findPage: (_e: string, p: string) => pages[p]}},
        {provide: ThemeService, useValue: {mode: signal(ThemeModes.light)}},
        {provide: GalleryService, useValue: {autoPollInterval: 0}},
        {provide: UploaderService, useValue: {canUpload: signal(false)}},
      ]
    });
    // the child components are not under test
    TestBed.overrideComponent(FrameComponent, {
      remove: {imports: [GallerySearchComponent, GalleryShareComponent, LanguageComponent, NgIconComponent]},
      add: {schemas: [NO_ERRORS_SCHEMA]}
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should not hide the always expanded navbar menu from assistive technology', async () => {
    const fixture = TestBed.createComponent(FrameComponent);
    fixture.componentRef.setInput('showSearch', true);
    await fixture.whenStable();

    const menu = (fixture.nativeElement as HTMLElement).querySelector('#navbarCollapse') as HTMLElement;
    expect(menu.getAttribute('aria-hidden')).toBeNull();
    expect(menu.style.display).not.toBe('none');
    expect(menu.querySelector('app-gallery-search')).not.toBeNull();
  });

  it('should show the icon of an extension page in the menu, or the default one', async () => {
    const originalLinks = Config.Gallery.NavBar.links;
    Config.Gallery.NavBar.links = ['with-icon', 'without'].map(id =>
      new NavigationLinkConfig(NavigationLinkTypes.extensionPage, undefined, undefined, undefined, 'ext', id));
    const page = (id: string, svgIcon?: { items: string }) => ({id, name: id, extensionId: 'ext', key: 'ext/' + id, navLink: {name: id, svgIcon}});
    pages = {'with-icon': page('with-icon', {items: '<circle r="5"/>'}), without: page('without')};
    try {
      const fixture = TestBed.createComponent(FrameComponent);
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      el.querySelector<HTMLElement>('#button-frame-menu')!.click();
      await fixture.whenStable();
      const items = [...document.querySelectorAll<HTMLElement>('a.dropdown-item.custom-name')];
      expect(items.map(i => i.textContent.trim())).toEqual(['with-icon', 'without']);
      expect(items[0].querySelector('app-extension-action-icon circle')).not.toBeNull();
      expect(items[0].querySelector('ng-icon')).toBeNull();
      expect(items[1].querySelector('app-extension-action-icon')).toBeNull();
      expect(items[1].querySelector('ng-icon')).not.toBeNull();
      fixture.destroy();
    } finally {
      Config.Gallery.NavBar.links = originalLinks;
    }
  });
});

// #1315: the navbar menu shows the number of server notifications to the admins
describe('FrameComponent notification badge', () => {
  const notifications = [{type: NotificationType.error, message: 'Using default admin user!'}];

  // renders the navbar with the real NotificationService, the server answers with the notifications
  const render = async (role: UserRoles): Promise<HTMLElement> => {
    vi.spyOn(DeviceHelper, 'isTouchDevice').mockReturnValue(false);
    const user = {id: 1, name: 'Alice', role} as UserDTO;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthenticationService, useValue: {
            user: signal<UserDTO>(user),
            isAdmin: signal(role >= UserRoles.Admin),
            isAuthenticated: (): boolean => true,
            isAuthorized: (r: UserRoles): boolean => role >= r
          }
        },
        {provide: NetworkService, useValue: {getJson: () => Promise.resolve(notifications)}},
        {provide: ToastService, useValue: {registerGroup: (): void => undefined, open: (): void => undefined}},
        {provide: QueryService, useValue: {params: signal({})}},
        {provide: NavigationService, useValue: {url: signal('/gallery')}},
        {provide: ExtensionService, useValue: {findPage: () => undefined}},
        {provide: ThemeService, useValue: {mode: signal(ThemeModes.light)}},
        {provide: GalleryService, useValue: {autoPollInterval: 0}},
        {provide: UploaderService, useValue: {canUpload: signal(false)}},
      ]
    });
    TestBed.overrideComponent(FrameComponent, {
      remove: {imports: [GallerySearchComponent, GalleryShareComponent, LanguageComponent, NgIconComponent]},
      add: {schemas: [NO_ERRORS_SCHEMA]}
    });
    const fixture = TestBed.createComponent(FrameComponent);
    await fixture.whenStable();
    // the notifications have arrived
    await vi.waitFor(() => expect(TestBed.inject(NotificationService).numberOfNotifications()).toBe(1));
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should not show the badge to a normal user', async () => {
    const el = await render(UserRoles.User);
    expect(el.querySelector('#button-frame-menu .navbar-badge')).toBeNull();
  });

  // #1315: the zoneless navbar renders the count once the request answers, without anything else changing
  it('should show the number of notifications to an admin once they arrive', async () => {
    const el = await render(UserRoles.Admin);
    expect(el.querySelector('#button-frame-menu .navbar-badge')?.textContent?.trim()).toBe('1');
  });
});
