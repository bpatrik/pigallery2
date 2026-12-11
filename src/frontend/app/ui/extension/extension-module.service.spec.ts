import {TestBed} from '@angular/core/testing';
import {computed, signal} from '@angular/core';
import {EXTENSION_MODULE_IMPORTER, ExtensionModuleService} from './extension-module.service';
import {ClientExtensionModule, ExtensionService} from './extension.service';
import {ExtensionContextService} from './extension-context.service';
import {AuthenticationService} from '../../model/network/authentication.service';
import {NotificationService} from '../../model/notification.service';
import {NavigationService} from '../../model/navigation.service';
import {Config} from '../../../../common/config/public/Config';
import {UserRoles} from '../../../../common/entities/UserDTO';
import {ExtensionElement, ExtensionModule} from '../../../../common/entities/extension/IClientUIConfig';

describe('ExtensionModuleService', () => {
  let service: ExtensionModuleService;
  let importer: ReturnType<typeof vi.fn<(url: string) => Promise<unknown>>>;
  let reloadPage: ReturnType<typeof vi.fn>;
  let notification: { error: ReturnType<typeof vi.fn> };
  const user = signal<{ role: UserRoles } | null>(null);
  const modules = signal<ClientExtensionModule[]>([]);
  // what the importer returns for a module file with this default export
  const exporting = (moduleClass: unknown): { default: unknown } => ({default: moduleClass});
  const moduleClass = (onInit: ExtensionModule['onInit']): new () => ExtensionModule => class implements ExtensionModule {
    onInit = onInit;
  };
  const elementClass = (): new () => ExtensionElement => class implements ExtensionElement {
    readonly tag = 'module-test-popup';
    readonly template = '<p>note</p>';
  };

  const A = '/extension/ext/ui/files/client/a.js?v=1';
  const B = '/extension/ext/ui/files/client/b.js?v=2';
  const OTHER = '/extension/other/ui/files/index.js?v=3';

  beforeEach(() => {
    importer = vi.fn<(url: string) => Promise<unknown>>(() => Promise.resolve({}));
    reloadPage = vi.fn();
    notification = {error: vi.fn()};
    user.set({role: UserRoles.User});
    modules.set([
      {extensionId: 'ext', path: 'client/a.js', url: A, kind: 'element'},
      {extensionId: 'ext', path: 'client/b.js', url: B, kind: 'element'},
      {extensionId: 'other', path: 'index.js', url: OTHER, kind: 'element'}
    ]);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        {provide: EXTENSION_MODULE_IMPORTER, useValue: importer},
        {provide: NavigationService, useValue: {reloadPage}},
        {provide: ExtensionService, useValue: {modules}},
        {provide: ExtensionContextService, useValue: {create: (extensionId: string) => ({extensionId, apiVersion: 1})}},
        {provide: AuthenticationService, useValue: {user, isAdmin: computed(() => (user()?.role ?? 0) >= UserRoles.Admin)}},
        {provide: NotificationService, useValue: notification}
      ]
    });
    service = TestBed.inject(ExtensionModuleService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // lets the effects run and the imports settle
  const settle = async (): Promise<void> => {
    TestBed.tick();
    await new Promise(resolve => setTimeout(resolve));
  };
  const imported = (): string[] => importer.mock.calls.map(c => c[0]);

  it('should load only the element, once, from the api url, and give its class', async () => {
    const ElementClass = elementClass();
    importer.mockResolvedValue(exporting(ElementClass));

    expect(await service.getElement('ext', 'client/b.js')).toBe(ElementClass);
    expect(await service.getElement('ext', 'client/b.js')).toBe(ElementClass);

    expect(imported()).toEqual([Config.Server.getApiUrl(B)]);
    expect(imported()[0]).toMatch(/^\/.*\/extension\/ext\/ui\/files\/client\/b\.js\?v=2$/);
  });

  it('should reject if the element fails, and not load it again', async () => {
    importer.mockRejectedValue(new Error('404'));

    await expect(service.getElement('ext', 'client/a.js')).rejects.toThrow('404');
    await expect(service.getElement('ext', 'client/a.js')).rejects.toThrow('404');
    expect(importer).toHaveBeenCalledTimes(1);
  });

  it('should reject at once if the user has no such element of the extension, also for a module', async () => {
    modules.set([...modules(), {extensionId: 'ext', path: 'client/start.js', url: A, kind: 'module'}]);
    await expect(service.getElement('ext', 'index.js')).rejects.toThrow('The extension ext has no client element index.js for this user');
    await expect(service.getElement('unknown', 'client/a.js')).rejects.toThrow('has no client element');
    await expect(service.getElement('ext', 'client/start.js')).rejects.toThrow('has no client element');
    expect(importer).not.toHaveBeenCalled();
  });

  it('should fail an element that exports no class', async () => {
    importer.mockResolvedValue(exporting({onInit: () => undefined}));

    await expect(service.getElement('ext', 'client/a.js')).rejects.toThrow('not a class');
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it('should load no module before start()', async () => {
    modules.set([{extensionId: 'ext', path: 'client/a.js', url: A, kind: 'module'}]);
    await settle();
    expect(importer).not.toHaveBeenCalled();
  });

  describe('modules', () => {
    beforeEach(() => {
      service.start();
      service.start(); // a second call changes nothing
    });

    it('should load them, not the elements, when the app gets them, and call their onInit() once', async () => {
      const onInit = vi.fn();
      importer.mockResolvedValue(exporting(moduleClass(onInit)));
      modules.set([
        {extensionId: 'ext', path: 'client/a.js', url: A, kind: 'module'},
        {extensionId: 'ext', path: 'client/b.js', url: B, kind: 'element'},
        {extensionId: 'other', path: 'index.js', url: OTHER, kind: 'module'}
      ]);
      await settle();

      expect(imported()).toEqual([Config.Server.getApiUrl(A), Config.Server.getApiUrl(OTHER)]);
      expect(onInit).toHaveBeenCalledTimes(2);
      expect(onInit).toHaveBeenCalledWith({extensionId: 'ext', apiVersion: 1});
      expect(onInit).toHaveBeenCalledWith({extensionId: 'other', apiVersion: 1});

      // new configs (e.g. after a reload of them) don't load or init them again
      modules.set([...modules()]);
      await settle();
      expect(importer).toHaveBeenCalledTimes(2);
      expect(onInit).toHaveBeenCalledTimes(2);
    });

    it('should log a failing import or onInit(), and tell an admin once per page', async () => {
      user.set({role: UserRoles.Admin});
      importer.mockImplementation(url => url.includes('other') ? Promise.reject(new Error('404')) :
        Promise.resolve(exporting(moduleClass(() => Promise.reject(new Error('onInit failed'))))));
      modules.set([{extensionId: 'ext', path: 'client/a.js', url: A, kind: 'module'},
        {extensionId: 'other', path: 'index.js', url: OTHER, kind: 'module'}]);
      await settle();

      expect(console.error).toHaveBeenCalledTimes(2);
      expect(notification.error).toHaveBeenCalledTimes(1);
      // the one that failed first (not /ext/: every message says 'extension')
      expect(notification.error.mock.calls[0][0]).toMatch(/ the extension (ext|other) failed/);
    });

    it('should only log for other users', async () => {
      importer.mockRejectedValue(new Error('404'));
      modules.set([{extensionId: 'ext', path: 'client/a.js', url: A, kind: 'module'}]);
      await settle();

      expect(console.error).toHaveBeenCalledTimes(1);
      expect(notification.error).not.toHaveBeenCalled();
    });
  });

  describe('when a user with another role logs in', () => {
    beforeEach(() => service.start());

    it('should reload the page if a module was loaded, but not at the logout or for the same role', async () => {
      modules.set([{extensionId: 'ext', path: 'client/a.js', url: A, kind: 'module'}]);
      await settle();
      user.set(null);
      TestBed.tick();
      user.set({role: UserRoles.User});
      TestBed.tick();
      expect(reloadPage).not.toHaveBeenCalled();

      user.set(null);
      TestBed.tick();
      user.set({role: UserRoles.Admin});
      TestBed.tick();
      expect(reloadPage).toHaveBeenCalledTimes(1);
    });

    it('should not reload if no module was loaded, only an element', async () => {
      importer.mockResolvedValue(exporting(elementClass()));
      await service.getElement('ext', 'client/a.js');
      TestBed.tick();
      user.set(null);
      TestBed.tick();
      user.set({role: UserRoles.Admin});
      TestBed.tick();
      expect(reloadPage).not.toHaveBeenCalled();
    });
  });
});
