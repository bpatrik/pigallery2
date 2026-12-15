import {TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import '../../../../common/config/public/Config';
import {ExtensionService} from './extension.service';
import {AuthenticationService} from '../../model/network/authentication.service';
import {NetworkService} from '../../model/network/network.service';
import {UserRoles} from '../../../../common/entities/UserDTO';
import {UIExtensionDTO} from '../../../../common/entities/extension/IClientUIConfig';

describe('ExtensionService', () => {
  const user = signal<{ role: UserRoles } | null>(null);
  let network: { getJson: ReturnType<typeof vi.fn> };

  const config = (id: string): UIExtensionDTO[] => [{
    extensionId: 'ext',
    actions: [
      {id, label: id, svgIcon: {items: ''}, target: 'media', placements: {mediaTile: {}}},
      {id: 'lightbox', label: 'x', svgIcon: {items: ''}, target: 'media', placements: {lightbox: {}}},
      {id: 'everywhere', label: 'x', svgIcon: {items: ''}, target: 'media', placements: {infoPanel: {}, mediaTile: {}, lightbox: {}}}
    ],
    sections: [
      {id: 'about', element: id + '.js', placements: {gallery: {views: ['root']}}},
      {id: 'rating', element: id + '.js', placements: {mediaTile: {show: 'always'}, infoPanel: {}}},
      {id: 'later', element: id + '.js', placements: {} as never}
    ],
    pages: [
      {id: 'timeline', element: id + '.js', navLink: {name: {hu: 'Idővonal', en: 'Timeline'}}, when: {minRole: UserRoles.User}},
      {id: 'hidden', element: id + '.js', when: {minRole: UserRoles.User}}
    ],
    modules: [
      {kind: 'element', path: id + '.js', url: '/extension/ext/ui/files/' + id + '.js?v=1'},
      {kind: 'module', path: 'start.js', url: '/extension/ext/ui/files/start.js?v=1'}
    ],
    searchKeywords: []
  }];

  beforeEach(() => {
    user.set(null);
    network = {getJson: vi.fn(() => Promise.resolve(config('for-user')))};
    TestBed.configureTestingModule({
      providers: [
        {provide: AuthenticationService, useValue: {user}},
        {provide: NetworkService, useValue: network},
      ]
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should load the actions again after login and logout', async () => {
    const service = TestBed.inject(ExtensionService);
    TestBed.tick();
    // the page brought the actions of its user
    expect(network.getJson).not.toHaveBeenCalled();
    expect(service.mediaTileActions()).toEqual([]);

    user.set({role: UserRoles.User});
    TestBed.tick();
    await Promise.resolve();
    expect(network.getJson).toHaveBeenCalledWith('/extensions/ui-config');
    expect(service.mediaTileActions().map(a => [a.extensionId, a.id])).toEqual([['ext', 'for-user'], ['ext', 'everywhere']]);
    expect(service.modules()).toEqual([
      {extensionId: 'ext', kind: 'element', path: 'for-user.js', url: '/extension/ext/ui/files/for-user.js?v=1'},
      {extensionId: 'ext', kind: 'module', path: 'start.js', url: '/extension/ext/ui/files/start.js?v=1'}
    ]);

    network.getJson.mockResolvedValueOnce([]);
    user.set(null);
    TestBed.tick();
    await Promise.resolve();
    expect(network.getJson).toHaveBeenCalledTimes(2);
    expect(service.mediaTileActions()).toEqual([]);
    expect(service.modules()).toEqual([]);
  });

  it('should list the actions of each placement, in their order', async () => {
    user.set({role: UserRoles.User});
    const service = TestBed.inject(ExtensionService);
    TestBed.tick();
    await Promise.resolve();
    expect(service.mediaTileActions().map(a => a.id)).toEqual(['for-user', 'everywhere']);
    expect(service.lightboxActions().map(a => a.id)).toEqual(['lightbox', 'everywhere']);
    expect(service.infoPanelActions().map(a => [a.extensionId, a.id])).toEqual([['ext', 'everywhere']]);
  });

  it('should list the sections of each placement with a key, and none of a page cached from before sections', async () => {
    user.set({role: UserRoles.User});
    const service = TestBed.inject(ExtensionService);
    TestBed.tick();
    await Promise.resolve();
    expect(service.gallerySections()).toEqual([{
      extensionId: 'ext', key: 'ext/about', id: 'about', element: 'for-user.js', placements: {gallery: {views: ['root']}}
    }]);

    // one section can be on the tiles and in the info panel
    expect(service.mediaTileSections().map(s => s.key)).toEqual(['ext/rating']);
    expect(service.infoPanelSections().map(s => s.key)).toEqual(['ext/rating']);
    expect(service.lightboxSections()).toEqual([]);

    network.getJson.mockResolvedValueOnce([{extensionId: 'old', actions: [], modules: []}]);
    await service.reload();
    expect(service.gallerySections()).toEqual([]);
    expect(service.mediaTileSections()).toEqual([]);
    expect(service.pages()).toEqual([]);
  });

  it('should list the pages with the name of their tab, and know when those of the user are there', async () => {
    const service = TestBed.inject(ExtensionService);
    TestBed.tick();
    expect(service.ready()).toBe(true);
    expect(service.pages()).toEqual([]);

    user.set({role: UserRoles.User});
    expect(service.ready()).toBe(false);
    let resolved = false;
    const whenReady = service.whenReady().then(() => resolved = true);
    await Promise.resolve();
    expect(resolved).toBe(false);
    TestBed.tick();
    await Promise.resolve();
    TestBed.tick();
    await whenReady;
    expect(service.ready()).toBe(true);
    expect(service.pages().map(p => [p.key, p.name])).toEqual([['ext/timeline', 'Timeline'], ['ext/hidden', '']]);
    expect(service.findPage('ext', 'hidden')?.element).toBe('for-user.js');
    expect(service.findPage('ext', 'unknown')).toBeUndefined();
    expect(service.findPage(undefined, undefined)).toBeUndefined();
  });

  it('should be ready without the pages, and say so, if they could not be loaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    network.getJson.mockRejectedValueOnce(new Error('offline'));
    user.set({role: UserRoles.User});
    const service = TestBed.inject(ExtensionService);
    TestBed.tick();
    await vi.waitFor(() => expect(service.ready()).toBe(true));
    expect(service.loadFailed()).toBe(true);
    expect(service.pages()).toEqual([]);

    await service.reload();
    expect(service.loadFailed()).toBe(false);
    expect(service.pages()).toHaveLength(2);
  });

  // the service starts with the first tile, which may come after the login on the login page (that brought no actions)
  it('should load them if the user logged in before the service started, and only once per role', async () => {
    user.set({role: UserRoles.User});
    const service = TestBed.inject(ExtensionService);
    TestBed.tick();
    await Promise.resolve();
    expect(network.getJson).toHaveBeenCalledTimes(1);
    expect(service.mediaTileActions().map(a => a.id)).toEqual(['for-user', 'everywhere']);

    user.set({role: UserRoles.User});
    TestBed.tick();
    expect(network.getJson).toHaveBeenCalledTimes(1);
  });
});
