import {Injectable, LOCALE_ID, inject} from '@angular/core';
import {Router} from '@angular/router';
import {ExtensionClientContext, LocalizedText} from '../../../../common/entities/extension/IClientUIConfig';
import {Config} from '../../../../common/config/public/Config';
import {Utils} from '../../../../common/Utils';
import {AuthenticationService} from '../../model/network/authentication.service';
import {NetworkService} from '../../model/network/network.service';
import {NotificationService} from '../../model/notification.service';

/**
 * Builds the context that the client modules and elements of extensions get: the user, the language and helpers for the
 * extension's routes, the app's pages and toasts.
 */
@Injectable({
  providedIn: 'root'
})
export class ExtensionContextService {
  private authService = inject(AuthenticationService);
  private networkService = inject(NetworkService);
  private notificationService = inject(NotificationService);
  private router = inject(Router);
  private locale = inject(LOCALE_ID);

  /**
   * The text in the locale, then its language, then English, then the first one there is.
   */
  public static translate(text: LocalizedText, locale: string): string {
    if (typeof text === 'string') {
      return text;
    }
    if (!text || typeof text !== 'object') {
      return '';
    }
    const lower = Object.fromEntries(Object.entries(text).map(([k, v]) => [k.toLowerCase(), v]));
    const loc = locale.toLowerCase();
    return lower[loc] ?? lower[loc.split('-')[0]] ?? lower['en'] ?? Object.values(text)[0] ?? '';
  }

  /** A path of the extension's routes, relative to the api path. */
  private static apiPath(extensionId: string, path: string): string {
    if (typeof path !== 'string') {
      throw new Error(`The path of an api call of the extension ${extensionId} must be a string`);
    }
    return Utils.concatUrls('/extension', extensionId, path);
  }

  /**
   * The context of an extension's elements and modules. Its `user` is always the current one.
   */
  public create(extensionId: string): ExtensionClientContext {
    const authService = this.authService;
    const apiPath = (path: string): string => ExtensionContextService.apiPath(extensionId, path);
    return {
      apiVersion: 1,
      extensionId,
      // read when used: a module keeps its context across logins (only a role change reloads the page)
      get user() {
        const user = authService.user();
        // only these: the session's user has more (e.g. its id and its allow and block lists)
        return user ? {name: user.name, role: user.role} : null;
      },
      locale: this.locale,
      t: (text) => ExtensionContextService.translate(text, this.locale),
      api: {
        url: (path) => Config.Server.getApiUrl(apiPath(path)),
        getJson: <T>(path: string, query?: Record<string, unknown>) => this.networkService.getJson<T>(apiPath(path), query),
        postJson: <T>(path: string, body: unknown = {}) => this.networkService.postJson<T>(apiPath(path), body as object)
      },
      navigate: (url) => this.navigate(url),
      toast: {
        success: (text) => this.notificationService.success(text),
        info: (text) => this.notificationService.info(text),
        warning: (text) => this.notificationService.warning(text),
        error: (text) => this.notificationService.error(text)
      }
    };
  }

  /** Only pages of the app: a path that starts with '/', not '//' (another host) or '/\'. */
  private navigate(url: string): Promise<boolean> {
    if (typeof url !== 'string' || !/^\/(?![/\\])/.test(url)) {
      return Promise.reject(new Error(`navigate() only opens pages of the app (a path that starts with '/'), not: ${String(url)}`));
    }
    return this.router.navigateByUrl(url);
  }
}
