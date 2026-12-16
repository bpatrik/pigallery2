import {NavigationLinkTypes} from '../../../common/config/Enums';
import {Injectable, Injector, computed, inject} from '@angular/core';
import {IsActiveMatchOptions, Router} from '@angular/router';
import {ShareService} from '../ui/gallery/share.service';
import {Config} from '../../../common/config/public/Config';

import {SearchQueryUtils} from '../../../common/SearchQueryUtils';
import {NavigationLinkConfig} from '../../../common/config/public/ClientConfig';
import {ExtensionService} from '../ui/extension/extension.service';

@Injectable({providedIn: 'root'})
export class NavigationService {
  private static readonly RETURN_URL = 'returnUrl';
  // shown without changing the address bar: it keeps the link, and a reload checks the link again
  public static readonly INVALID_SHARING_URL = '/invalidSharing';
  private router = inject(Router);
  private shareService = inject(ShareService);
  private injector = inject(Injector);
  // the url of the last successful navigation (the same as router.url once the navigation finished)
  public readonly url = computed((): string => {
    const navigation = this.router.lastSuccessfulNavigation();
    return navigation?.finalUrl ? this.router.serializeUrl(navigation.finalUrl) : this.router.url;
  });
  // whether the app has shown a page yet (the first navigation can still be on its way, e.g. waiting for a guard)
  public readonly hasNavigated = computed((): boolean => this.router.lastSuccessfulNavigation() !== null);

  /** Loads the page again from the server. */
  public reloadPage(): void {
    window.location.reload();
  }

  public isLoginPage(): boolean {
    return (
      // with or without the url to return to
      this.router.isActive('login',
        {paths: 'exact', queryParams: 'ignored', fragment: 'ignored', matrixParams: 'ignored'} as IsActiveMatchOptions) ||
      this.router.isActive('shareLogin',
        {paths: 'exact', queryParams: 'ignored', fragment: 'ignored', matrixParams: 'ignored'} as IsActiveMatchOptions)
    );
  }


  public isErrorPage(): boolean {
    return (
      this.router.isActive('error',
        {paths: 'exact', queryParams: 'exact', fragment: 'ignored', matrixParams: 'ignored'} as IsActiveMatchOptions)
    );
  }

  /**
   * @param returnUrl the url of this app to open after the login (e.g. where the session ended)
   */
  public async toLogin(returnUrl?: string): Promise<boolean> {
    await this.shareService.wait();
    if (this.shareService.isSharing()) {
      const publicSharing = await this.shareService.getPublicSharing();
      if (!publicSharing) {
        return this.toInvalidSharing();
      }
      if (publicSharing.passwordProtected === true) {
        return this.router.navigate(['shareLogin'], {
          queryParams: {sk: this.shareService.getSharingKey()},
        });
      } else {
        console.error('Navigating to share login without password protection. Something went somewhere off');
        return this.toError();
      }
    } else {
      if (returnUrl && NavigationService.isReturnUrl(returnUrl)) {
        return this.router.navigate(['login'], {queryParams: {[NavigationService.RETURN_URL]: returnUrl}});
      }
      return this.router.navigate(['login']);
    }
  }

  /**
   * Opens the url that the login page was opened for (#1306), or the default page.
   */
  public async toAfterLogin(): Promise<boolean> {
    const returnUrl: unknown = this.router.parseUrl(this.router.url).queryParams[NavigationService.RETURN_URL];
    if (typeof returnUrl === 'string' && NavigationService.isReturnUrl(returnUrl)) {
      return this.router.navigateByUrl(returnUrl);
    }
    return this.toDefault();
  }

  /**
   * Only a page of this app (a path, never another site), and not a login page.
   */
  private static isReturnUrl(url: string): boolean {
    return /^\/(?![/\\])/.test(url) && // a path, not another site
      !/^\/(login|shareLogin)?([?#/]|$)/.test(url); // not a login page ('/' redirects to the login page too)
  }

  public async toDefault(): Promise<boolean> {
    await this.shareService.wait();
    if (this.shareService.isSharing()) {
      return this.router.navigate(['/share', this.shareService.getSharingKey()]);
    } else {
      const link = await this.getStartLink();
      if (link) {
        switch (link.type) {
          case NavigationLinkTypes.extensionPage:
            return this.router.navigate(['/ext', link.extensionId, link.extensionPageId]);
          case NavigationLinkTypes.gallery:
            return this.router.navigate(['gallery', '']);
          case NavigationLinkTypes.albums:
            return this.router.navigate(['albums']);
          case NavigationLinkTypes.faces:
            return this.router.navigate(['faces']);
          case NavigationLinkTypes.search:
            // a search link without a query has nowhere to go, fall back to the gallery
            if (link.SearchQuery) {
              return this.router.navigate(['search', SearchQueryUtils.urlify(link.SearchQuery)]);
            }
            console.error('First navbar link is a search without a query, falling back to the gallery.');
            break;
          default:
            console.error('nowhere to navigate.');
        }
      }

      return this.router.navigate(['gallery', '']);
    }
  }

  /** The first link of the navbar, without the extension pages that the user can't open. */
  private async getStartLink(): Promise<NavigationLinkConfig | undefined> {
    const links = Config.Gallery.NavBar.links ?? [];
    if (links[0]?.type !== NavigationLinkTypes.extensionPage) {
      return links[0];
    }
    const extensionService = this.injector.get(ExtensionService);
    // right after a login, the pages of the user are still on their way
    await extensionService.whenReady();
    return links.find(l => l.type !== NavigationLinkTypes.extensionPage || extensionService.findPage(l.extensionId, l.extensionPageId));
  }

  public async toGallery(): Promise<boolean> {
    await this.shareService.wait();
    if (this.shareService.isSharing()) {
      return this.router.navigate(['share', this.shareService.getSharingKey()]);
    } else {
      return this.router.navigate(['gallery', '']);
    }
  }

  public async search(searchText: string): Promise<boolean> {
    return this.router.navigate(['search', searchText]);
  }

  /**
   * A missing, expired or deleted sharing link (#1307).
   */
  public toInvalidSharing(): Promise<boolean> {
    return this.router.navigateByUrl(NavigationService.INVALID_SHARING_URL, {skipLocationChange: true});
  }

  public async toError(): Promise<boolean> {
    return this.router.navigate(['error']);
  }
}
