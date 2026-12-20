import {NavigationLinkTypes, ScrollUpModes, ThemeModes} from '../../../../common/config/Enums';
import { Component, ElementRef, ViewEncapsulation, computed, inject, input, viewChild } from '@angular/core';
import {RouterLink} from '@angular/router';
import {AuthenticationService} from '../../model/network/authentication.service';
import {UserRoles} from '../../../../common/entities/UserDTO';
import {Config} from '../../../../common/config/public/Config';
import {NotificationService} from '../../model/notification.service';
import {QueryService} from '../../model/query.service';
import {NavigationLinkConfig} from '../../../../common/config/public/ClientConfig';
import {SearchQueryDTO} from '../../../../common/entities/SearchQueryDTO';
import {Utils} from '../../../../common/Utils';
import {PageHelper} from '../../model/page.helper';
import {PageScrollService} from '../../model/page-scroll.service';
import {BsDropdownDirective, BsDropdownMenuDirective, BsDropdownToggleDirective} from 'ngx-bootstrap/dropdown';
import {LanguageComponent} from '../language/language.component';
import {ThemeService} from '../../model/theme.service';
import {DeviceHelper} from '../../model/device.helper';
import {LoadingBarModule} from '@ngx-loading-bar/core';
import {IconComponent} from '../../icon.component';
import {GallerySearchComponent} from '../gallery/search/search.gallery.component';
import {GalleryShareComponent} from '../gallery/share/share.gallery.component';
import {NgIconComponent} from '@ng-icons/core';
import {FormsModule} from '@angular/forms';
import {GalleryService} from '../gallery/gallery.service';
import {UploaderService} from '../gallery/uploader/uploader.service';
import {SearchQueryUtils} from '../../../../common/SearchQueryUtils';
import {NavigationService} from '../../model/navigation.service';
import {ExtensionService} from '../extension/extension.service';
import {ActionIconComponent} from '../extension/action-icon/action-icon.component';
import {IClientSVGIconConfig} from '../../../../common/entities/extension/IClientUIConfig';

// a navbar link with its state
export interface NavbarLinkItem {
  link: NavigationLinkConfig;
  active: boolean;
  // the /search route parameter of a search link
  searchUrl?: string;
  // the tab of an extension page, if the user may open it
  extensionPage?: { name: string, route: string[], svgIcon?: IClientSVGIconConfig };
}

@Component({
  selector: 'app-frame',
  host: {
    '(window:scroll)': 'onScroll()',
    '(document:click)': 'onDocumentClick($event)'
  },
  templateUrl: './frame.component.html',
  styleUrl: './frame.component.css',
  encapsulation: ViewEncapsulation.Emulated,
  imports: [
    LoadingBarModule,
    RouterLink,
    IconComponent,
    GallerySearchComponent,
    GalleryShareComponent,
    NgIconComponent,
    LanguageComponent,
    BsDropdownDirective,
    BsDropdownToggleDirective,
    BsDropdownMenuDirective,
    FormsModule,
    ActionIconComponent
],
})
export class FrameComponent {
  private authService = inject(AuthenticationService);
  notificationService = inject(NotificationService);
  queryService = inject(QueryService);
  private navigationService = inject(NavigationService);
  private pageScroll = inject(PageScrollService);
  private extensionService = inject(ExtensionService);
  themeService = inject(ThemeService);
  galleryService = inject(GalleryService);
  uploadService = inject(UploaderService);

  readonly showSearch = input(false);
  readonly showShare = input(false);
  public readonly user = this.authService.user;
  public readonly isAdmin = this.authService.isAdmin;
  public readonly authenticationRequired = Config.Users.authenticationRequired;
  public readonly title = Config.Server.applicationTitle;
  public readonly navbarLinks = Config.Gallery.NavBar.links;
  public readonly NavigationLinkTypes = NavigationLinkTypes;
  public readonly stringify = JSON.stringify;
  public readonly themesEnabled = Config.Gallery.Themes.enabled;
  public readonly svgIcon = Config.Server.svgIcon;
  public shouldHideNavbar = false;
  public navbarKeepTop = true;
  public animateNavbar = false;
  public fixNavbarOnTop = false;
  readonly dropdownMenu = viewChild<ElementRef>('dropdownMenu');
  readonly navContainer = viewChild.required<ElementRef>('navContainer');
  readonly dropdown = viewChild<BsDropdownDirective>('dropdown');
  readonly languageSelector = viewChild<LanguageComponent>('languageSelector');
  ThemeModes = ThemeModes;
  public readonly enableScrollUpButton: boolean;
  /* sticky top navbar */
  private lastScroll = {
    any: 0,
    up: 0,
    down: 0
  };

  public readonly isFacesAvailable = computed((): boolean =>
    Config.Faces.enabled &&
    this.authService.isAuthorized(Config.Faces.readAccessMinRole)
  );

  public readonly isGalleryAvailable = computed((): boolean =>
    this.authService.isAuthorized(UserRoles.User)
  );

  public readonly isCustomLinksAvailable = computed((): boolean =>
    this.authService.isAuthorized(UserRoles.User)
  );

  public readonly isAlbumsAvailable = computed((): boolean =>
    Config.Album.enabled &&
    this.authService.isAuthorized(Config.Album.readAccessMinRole)
  );

  // the navbar links with their active state, that follows the url
  public readonly navbarLinkItems = computed((): NavbarLinkItem[] => {
    const url = this.navigationService.url();
    return this.navbarLinks.map((link): NavbarLinkItem => {
      switch (link.type) {
        case NavigationLinkTypes.albums:
          return {link, active: url.startsWith('/albums')};
        case NavigationLinkTypes.faces:
          return {link, active: url.startsWith('/faces')};
        case NavigationLinkTypes.gallery:
          return {link, active: url.startsWith('/gallery')};
        case NavigationLinkTypes.url:
          return {link, active: !!link.url && url.startsWith(link.url)};
        case NavigationLinkTypes.search:
          return {
            link,
            active: !!link.SearchQuery && FrameComponent.isSearchActive(url, link.SearchQuery),
            searchUrl: link.SearchQuery ? SearchQueryUtils.urlify(link.SearchQuery) : undefined
          };
        case NavigationLinkTypes.extensionPage: {
          const page = this.extensionService.findPage(link.extensionId, link.extensionPageId);
          return page ? {
            link,
            active: decodeURIComponent(url.split(/[?#]/)[0]) === '/ext/' + page.key,
            extensionPage: {name: link.name || page.name || page.id, route: ['/ext', page.extensionId, page.id], svgIcon: page.navLink?.svgIcon}
          } : {link, active: false};
        }
        default:
          return {link, active: false};
      }
    });
  });

  constructor() {
    this.enableScrollUpButton = Config.Gallery.NavBar.showScrollUpButton === ScrollUpModes.always || (Config.Gallery.NavBar.showScrollUpButton === ScrollUpModes.mobileOnly && DeviceHelper.isTouchDevice());
  }

  private static isSearchActive(url: string, searchQuery: SearchQueryDTO): boolean {
    if (!url.startsWith('/search')) {
      return false;
    }
    try {
      const rawUrl = url.substring('/search/'.length);
      const sq = JSON.parse(decodeURIComponent(rawUrl)) as SearchQueryDTO;
      return sq.type == searchQuery.type && Utils.equalsFilter(sq, searchQuery);
    } catch {
      // ignored
    }
    return false;
  }

  logout(): void {
    this.authService.logout();
  }

  onScroll(): void {
    const scrollPosition = PageHelper.ScrollY;
    const shift = this.pageScroll.takeShift();
    this.lastScroll.any += shift;
    this.lastScroll.up += shift;
    this.lastScroll.down += shift;
    // a drag goes up and down to find a photo: the navbar would come and go
    const dragged = this.pageScroll.handleDragged;
    const up = this.lastScroll.any > scrollPosition;
    const down = this.lastScroll.any < scrollPosition;
    const upDelay = !dragged && up && this.lastScroll.down > scrollPosition + window.innerHeight * Config.Gallery.NavBar.NavbarShowDelay;
    const downDelay = dragged || (down && this.lastScroll.up < scrollPosition - window.innerHeight * Config.Gallery.NavBar.NavbarHideDelay);
    // We are the top where the navbar by default lives
    if (this.navContainer().nativeElement.offsetHeight > scrollPosition) {
      // do not force move navbar up when we are scrolling up from bottom
      if (this.shouldHideNavbar != false || scrollPosition <= 0) {
        this.navbarKeepTop = true;
      }
      if (down) { // scroll down
        this.shouldHideNavbar = true;
      }

    } else {
      // enable navigation once we left the top part to prevent hide extra animation
      this.animateNavbar = !(this.navbarKeepTop && down);
      this.navbarKeepTop = false;

      if (downDelay) { // scroll down
        this.dropdown()?.hide();
        this.languageSelector()?.dropdown()?.hide();
      }
    }

    if (upDelay) { //scroll up
      this.shouldHideNavbar = false;
    } else if (downDelay) { // scroll down
      this.shouldHideNavbar = true;
    }

    if (dragged) { // the next scroll starts from here
      this.lastScroll.up = scrollPosition;
      this.lastScroll.down = scrollPosition;
    } else if (up) { //scroll up
      this.lastScroll.up = scrollPosition;
    } else if (down) { // scroll down
      this.lastScroll.down = scrollPosition;
    }

    this.lastScroll.any = scrollPosition;
  }

  /**
   * Closes the navbar menu on a click outside of it.
   * The menu has no autoClose, so its submenus (Tools, language) and controls (theme, switches) keep it open:
   * a click inside any dropdown menu (the submenus are rendered into the body) or on the toggle does not close it.
   * composedPath(), not the target: the click may re-render the clicked element (e.g.: the theme button's icon).
   */
  onDocumentClick(event: Event): void {
    const dropdown = this.dropdown();
    if (!dropdown?.isOpen) {
      return;
    }
    const inside = event.composedPath().some((el) =>
      el instanceof Element && el.matches('.dropdown-menu, #button-frame-menu'));
    if (!inside) {
      dropdown.hide();
    }
  }

  scrollUp(): void {
    PageHelper.ScrollY = 0;
  }

}

