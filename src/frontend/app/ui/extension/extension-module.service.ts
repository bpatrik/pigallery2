import {Injectable, InjectionToken, Injector, effect, inject, untracked} from '@angular/core';
import {Config} from '../../../../common/config/public/Config';
import {ExtensionElement, ExtensionModule} from '../../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../../common/entities/UserDTO';
import {AuthenticationService} from '../../model/network/authentication.service';
import {NavigationService} from '../../model/navigation.service';
import {NotificationService} from '../../model/notification.service';
import {ExtensionContextService} from './extension-context.service';
import {ExtensionService} from './extension.service';

/**
 * Imports an extension's client module from its url. A token, so tests can fake the browser's `import()`.
 */
export const EXTENSION_MODULE_IMPORTER = new InjectionToken<(url: string) => Promise<unknown>>('EXTENSION_MODULE_IMPORTER', {
  providedIn: 'root',
  // a runtime url: the bundler must leave it to the browser
  factory: () => (url: string) => import(/* @vite-ignore */ url)
});

/** The class of an extension's element: the default export of its module. */
export type ExtensionElementClass = new () => ExtensionElement;

/**
 * Loads the client code of extensions, each file once per page: the modules when the app gets them (once {@link start} was called),
 * the elements the first time they are needed (e.g. as an action's element). The default export of each is a class:
 * a module is created and its `onInit(context)` called; an element's class gets an instance for every use (see ElementComponent).
 * A failing module or element is logged (and shown to admins once per page); the rest of the app keeps working.
 * When a user with another role logs in after a module was loaded, the page reloads.
 */
@Injectable({
  providedIn: 'root'
})
export class ExtensionModuleService {
  private importer = inject(EXTENSION_MODULE_IMPORTER);
  private navigationService = inject(NavigationService);
  private extensionService = inject(ExtensionService);
  private extensionContextService = inject(ExtensionContextService);
  private authService = inject(AuthenticationService);
  private notificationService = inject(NotificationService);
  private injector = inject(Injector);
  // per url; a failed module stays failed until the page is reloaded
  private readonly modules = new Map<string, Promise<unknown>>();
  private started = false;
  private failureShown = false;
  // the role whose modules run on this page (the server gives each role its own); null before the first module
  private moduleRole: UserRoles | null = null;

  constructor() {
    // The code of a module can't be unloaded: when a user with another role logs in, only a new page gives them their own modules.
    // Not at the logout: it would race the logout request and lose the app's message (e.g. that the session ended).
    // Elements don't count: each is checked against the user's own list when it is shown.
    effect(() => {
      const role = this.authService.user()?.role;
      if (role !== undefined && this.moduleRole !== null && role !== this.moduleRole) {
        this.navigationService.reloadPage();
      }
    });
  }

  /**
   * Loads the modules from now on: those the user has, and those of every later user. The app calls it when it starts.
   */
  public start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    effect(() => {
      const modules = this.extensionService.modules().filter(m => m.kind === 'module');
      // a failed one is already reported
      untracked(() => modules.forEach(m => this.loadModule(m.extensionId, m.url).catch(() => undefined)));
    }, {injector: this.injector});
  }

  /**
   * The element of the extension (its path, e.g. an action's `element`), once its module is loaded.
   * Rejects if the user can't load it, or it fails.
   */
  public getElement(extensionId: string, path: string): Promise<ExtensionElementClass> {
    const element = this.extensionService.modules().find(m => m.kind === 'element' && m.extensionId === extensionId && m.path === path);
    if (!element) {
      return Promise.reject(new Error(`The extension ${extensionId} has no client element ${path} for this user`));
    }
    return this.load(extensionId, element.url, (ElementClass: ExtensionElementClass) => ElementClass);
  }

  /** Imports the module, once per url, creates it and calls its onInit(). */
  private loadModule(extensionId: string, url: string): Promise<void> {
    this.moduleRole ??= this.authService.user()?.role ?? null;
    return this.load(extensionId, url, async (ModuleClass: new () => ExtensionModule): Promise<void> => {
      await new ModuleClass().onInit?.(this.extensionContextService.create(extensionId));
    });
  }

  /** Imports the file once per url and gives its default export, a class, to `setUp` (also only once). */
  private load<C, T>(extensionId: string, url: string, setUp: (DefaultClass: new () => C) => T | Promise<T>): Promise<T> {
    let loaded = this.modules.get(url) as Promise<T> | undefined;
    if (!loaded) {
      loaded = this.importer(Config.Server.getApiUrl(url)).then((m): T | Promise<T> => {
        const DefaultClass = (m as { default?: unknown }).default;
        if (typeof DefaultClass !== 'function') {
          throw new Error('The default export of the module is not a class');
        }
        return setUp(DefaultClass as new () => C);
      });
      loaded.catch(e => this.reportFailure(extensionId, url, e));
      this.modules.set(url, loaded);
    }
    return loaded;
  }

  private reportFailure(extensionId: string, url: string, error: unknown): void {
    console.error(`Extension ${extensionId}: the client module ${url} failed`, error);
    if (this.failureShown || !this.authService.isAdmin()) {
      return;
    }
    this.failureShown = true;
    this.notificationService.error(
      $localize`The browser code of the extension ${extensionId}:extensionId: failed. The rest of the app works; the details are in the browser console.`);
  }
}
