import {NavigationLinkTypes} from '../../../common/config/Enums';
import {TestBed} from '@angular/core/testing';
import {DefaultUrlSerializer, Router} from '@angular/router';
import {NavigationService} from './navigation.service';
import {ShareService} from '../ui/gallery/share.service';
import {PublicSharingDTO} from '../../../common/entities/SharingDTO';
import {Config} from '../../../common/config/public/Config';
import {NavigationLinkConfig} from '../../../common/config/public/ClientConfig';
import {SearchQueryTypes, TextSearch} from '../../../common/entities/SearchQueryDTO';
import {SearchQueryUtils} from '../../../common/SearchQueryUtils';
import {ExtensionService} from '../ui/extension/extension.service';

describe('NavigationService', () => {

  // the pages of the user, as <extension id>/<page id>; they arrive with whenReady()
  let extensionPages: string[];
  const extensionService = {
    whenReady: vi.fn(),
    findPage: (extensionId: string, pageId: string) => extensionPages.find(p => p === extensionId + '/' + pageId)
  };
  beforeEach(() => {
    extensionPages = [];
    extensionService.whenReady.mockReset();
  });

  const setUp = (publicSharing: PublicSharingDTO | null, isSharing = true, url = '/') => {
    const serializer = new DefaultUrlSerializer();
    const router = {
      navigate: vi.fn(), navigateByUrl: vi.fn(), isActive: vi.fn(), url,
      parseUrl: (u: string) => serializer.parse(u)
    };
    router.navigate.mockReturnValue(Promise.resolve(true));
    router.navigateByUrl.mockReturnValue(Promise.resolve(true));
    const shareService = {
      wait: () => Promise.resolve(),
      isSharing: () => isSharing,
      getSharingKey: () => 'key',
      getPublicSharing: vi.fn().mockReturnValue(Promise.resolve(publicSharing))
    };
    TestBed.configureTestingModule({
      providers: [
        {provide: Router, useValue: router},
        {provide: ShareService, useValue: shareService},
        {provide: ExtensionService, useValue: extensionService},
      ]
    });
    const service = TestBed.inject(NavigationService);
    return {router, shareService, service};
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('toLogin', () => {
    it('should navigate to share login for password protected sharing', async () => {
      const {router, shareService, service} = setUp({sharingKey: 'key', passwordProtected: true});
      await service.toLogin();
      expect(shareService.getPublicSharing).toHaveBeenCalled();
      expect(router.navigate).toHaveBeenCalledWith(['shareLogin'], {queryParams: {sk: 'key'}});
    });

    // #1307: e.g. a guest opens a missing or expired sharing link; the address bar keeps the link
    it('should show the invalid link page, if the sharing info is not available', async () => {
      const {router, service} = setUp(null);
      await service.toLogin();
      expect(router.navigateByUrl).toHaveBeenCalledWith('/invalidSharing', {skipLocationChange: true});
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('should navigate to login without sharing', async () => {
      const {router, shareService, service} = setUp(null, false);
      await service.toLogin();
      expect(shareService.getPublicSharing).not.toHaveBeenCalled();
      expect(router.navigate).toHaveBeenCalledWith(['login']);
    });

    // #1306: the login takes the user back to where the session ended
    it('should keep the url to return to after the login', async () => {
      const {router, service} = setUp(null, false);
      await service.toLogin('/gallery/%C3%81rv%C3%ADzt%C5%B1r%C5%91?p=IMG_8943.jpg');
      expect(router.navigate).toHaveBeenCalledWith(['login'], {queryParams: {returnUrl: '/gallery/%C3%81rv%C3%ADzt%C5%B1r%C5%91?p=IMG_8943.jpg'}});
    });

    it('should not return to the login page itself', async () => {
      const {router, service} = setUp(null, false);
      await service.toLogin('/login?returnUrl=%2Fgallery');
      expect(router.navigate).toHaveBeenCalledWith(['login']);
    });
  });

  describe('toAfterLogin (#1306)', () => {
    const loginUrl = (returnUrl: string): string => '/login?returnUrl=' + encodeURIComponent(returnUrl);

    it('should open the url the login page was opened for, with accents and the lightbox', async () => {
      const target = '/gallery/' + encodeURIComponent('Árvíztűrő tükörfúrógép') + '?p=IMG_8943.jpg';
      const {router, service} = setUp(null, false, loginUrl(target));
      await service.toAfterLogin();
      expect(router.navigateByUrl).toHaveBeenCalledWith(target);
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it('should open the default page without a url to return to', async () => {
      const {router, service} = setUp(null, false, '/login');
      await service.toAfterLogin();
      expect(router.navigateByUrl).not.toHaveBeenCalled();
      expect(router.navigate).toHaveBeenCalledWith(['gallery', '']);
    });

    // only a path of this app: never another site
    for (const returnUrl of ['https://example.com/', '//example.com/gallery', '/\\example.com', 'gallery', '/', '/?p=x', '/login', '/shareLogin?sk=key']) {
      it('should ignore ' + returnUrl, async () => {
        const {router, service} = setUp(null, false, loginUrl(returnUrl));
        await service.toAfterLogin();
        expect(router.navigateByUrl).not.toHaveBeenCalled();
        expect(router.navigate).toHaveBeenCalledWith(['gallery', '']);
      });
    }
  });

  describe('toDefault', () => {
    let originalLinks: NavigationLinkConfig[];
    beforeEach(() => {
      originalLinks = Config.Gallery.NavBar.links;
    });
    afterEach(() => {
      Config.Gallery.NavBar.links = originalLinks;
    });

    it('should navigate to the url friendly search of the first link', async () => {
      const searchQuery = {type: SearchQueryTypes.any_text, value: 'cat'} as TextSearch;
      Config.Gallery.NavBar.links = [new NavigationLinkConfig(NavigationLinkTypes.search, 'Cats', searchQuery)];
      const {router, service} = setUp(null, false);
      await service.toDefault();
      expect(router.navigate).toHaveBeenCalledWith(['search', SearchQueryUtils.urlify(searchQuery)]);
    });

    describe('with an extension page as the first link', () => {
      const pageLink = (pageId: string): NavigationLinkConfig =>
        new NavigationLinkConfig(NavigationLinkTypes.extensionPage, undefined, undefined, undefined, 'ext', pageId);

      it('should open the page, once the pages of the user arrived', async () => {
        Config.Gallery.NavBar.links = [pageLink('timeline'), new NavigationLinkConfig(NavigationLinkTypes.albums)];
        extensionService.whenReady.mockImplementation(async () => extensionPages = ['ext/timeline']);
        const {router, service} = setUp(null, false);
        await service.toDefault();
        expect(router.navigate).toHaveBeenCalledWith(['/ext', 'ext', 'timeline']);
      });

      it('should open the next link the user can open, or the gallery', async () => {
        Config.Gallery.NavBar.links = [pageLink('timeline'), pageLink('map'), new NavigationLinkConfig(NavigationLinkTypes.albums)];
        const {router, service} = setUp(null, false);
        await service.toDefault();
        expect(router.navigate).toHaveBeenLastCalledWith(['albums']);

        extensionPages = ['ext/map'];
        await service.toDefault();
        expect(router.navigate).toHaveBeenLastCalledWith(['/ext', 'ext', 'map']);

        extensionPages = [];
        Config.Gallery.NavBar.links = [pageLink('timeline')];
        await service.toDefault();
        expect(router.navigate).toHaveBeenLastCalledWith(['gallery', '']);
      });

      it('should not wait for the extensions with another first link', async () => {
        Config.Gallery.NavBar.links = [new NavigationLinkConfig(NavigationLinkTypes.faces), pageLink('timeline')];
        const {router, service} = setUp(null, false);
        await service.toDefault();
        expect(router.navigate).toHaveBeenCalledWith(['faces']);
        expect(extensionService.whenReady).not.toHaveBeenCalled();
      });
    });

    it('should fall back to the gallery for a search link without a query (#1176)', async () => {
      Config.Gallery.NavBar.links = [new NavigationLinkConfig(NavigationLinkTypes.search)];
      const {router, service} = setUp(null, false);
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await service.toDefault();
      expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['gallery', '']);
      expect(console.error).toHaveBeenCalledWith('First navbar link is a search without a query, falling back to the gallery.');
    });
  });
});
