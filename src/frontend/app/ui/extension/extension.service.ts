import {Injectable, Injector, LOCALE_ID, Signal, computed, effect, inject, signal, untracked} from '@angular/core';
import {toObservable} from '@angular/core/rxjs-interop';
import {firstValueFrom} from 'rxjs';
import {filter} from 'rxjs/operators';
import {
  UIActionPlacement,
  UIClientModuleDTO,
  UIGalleryActionDTO,
  UIMediaActionDTO,
  UIExtensionDTO,
  UIPageDTO,
  UISectionDTO,
  UISectionPlacement
} from '../../../../common/entities/extension/IClientUIConfig';
import {getInjectedUIExtensionConfigs, getInjectedUser} from '../../model/server-inject';
import {AuthenticationService} from '../../model/network/authentication.service';
import {NetworkService} from '../../model/network/network.service';
import {Config} from '../../../../common/config/public/Config';
import {UserRoles} from '../../../../common/entities/UserDTO';
import {ExtensionContextService} from './extension-context.service';

/**
 * A media action with the extension it belongs to.
 */
export interface ClientExtensionAction extends UIMediaActionDTO {
  extensionId: string;
}

/**
 * A gallery action (about the folder or search that is open) with the extension it belongs to.
 */
export interface ClientExtensionGalleryAction extends UIGalleryActionDTO {
  extensionId: string;
  /** Unique across the extensions, for `track`. */
  key: string;
}

/**
 * A section with the extension it belongs to.
 */
export interface ClientExtensionSection extends UISectionDTO {
  extensionId: string;
  /** Unique across the extensions, for `track`. */
  key: string;
}

/**
 * A page with the extension it belongs to.
 */
export interface ClientExtensionPage extends UIPageDTO {
  extensionId: string;
  /** Unique across the extensions, for `track`. */
  key: string;
  /** The name of its tab in the app's language; '' if it has none. */
  name: string;
}

/**
 * A client module with the extension it belongs to.
 */
export interface ClientExtensionModule extends UIClientModuleDTO {
  extensionId: string;
}

@Injectable({
  providedIn: 'root'
})
export class ExtensionService {
  private authService = inject(AuthenticationService);
  private networkService = inject(NetworkService);
  private locale = inject(LOCALE_ID);
  private injector = inject(Injector);

  // what the user may see; the server filters it by role
  private readonly configs = signal<UIExtensionDTO[]>(getInjectedUIExtensionConfigs() ?? []);
  private readonly role = computed(() => this.authService.user()?.role ?? null);
  // the role the actions were loaded for: the page brought those of the user it was opened by
  private loadedFor: UserRoles | null = getInjectedUser()?.role ?? null;
  private requestId = 0;
  // the role that `configs` belongs to: after a login or logout, not the user's until the new ones arrive
  private readonly configsRole = signal<UserRoles | null>(this.loadedFor);
  /** False while the UI config of the user is on its way: a page that is missing may still come. */
  public readonly ready = computed((): boolean => this.configsRole() === this.role());
  /** The UI config of the user could not be loaded. */
  public readonly loadFailed = signal(false);

  /** The actions on media tiles, in the order of the extensions and their actions. */
  public readonly mediaTileActions = this.mediaActionsAt('mediaTile');
  /** The actions in the lightbox's top bar (its ☰ menu on small screens). */
  public readonly lightboxActions = this.mediaActionsAt('lightbox');
  /** The actions in the lightbox's info panel. */
  public readonly infoPanelActions = this.mediaActionsAt('infoPanel');
  /** The actions in the gallery navbar, in the order of the extensions and their actions. */
  public readonly galleryNavbarActions = computed((): ClientExtensionGalleryAction[] =>
    this.configs().flatMap(c => c.actions
      .filter((a): a is UIGalleryActionDTO => a.target === 'gallery' && a.placements.galleryNavbar !== undefined)
      .map(a => ({...a, extensionId: c.extensionId, key: c.extensionId + '/' + a.id}))));

  /** The sections in the gallery, in the order of the extensions and their sections. */
  public readonly gallerySections = this.sectionsAt('gallery');
  public readonly infoPanelSections = this.sectionsAt('infoPanel');
  public readonly lightboxSections = this.sectionsAt('lightbox');
  /** The sections on the media tiles of the grid. */
  public readonly mediaTileSections = this.sectionsAt('mediaTile');
  /** The elements that show the media itself in the lightbox, in the place of the app's photo or video. */
  public readonly lightboxContentSections = this.sectionsAt('lightboxContent');
  /** The elements that show the media itself on the tiles, in the place of the app's thumbnail. */
  public readonly mediaTileContentSections = this.sectionsAt('mediaTileContent');

  /** The pages the user may open, in the order of the extensions and their pages. */
  public readonly pages = computed((): ClientExtensionPage[] =>
    // a page cached from before pages has none
    this.configs().flatMap(c => (c.pages ?? []).map(p => ({
      ...p, extensionId: c.extensionId, key: c.extensionId + '/' + p.id,
      name: p.navLink ? ExtensionContextService.translate(p.navLink.name, this.locale) : ''
    }))));

  /** The client modules the user may load, in the order of the extensions. */
  public readonly modules = computed((): ClientExtensionModule[] =>
    this.configs().flatMap(c => (c.modules ?? []).map(m => ({...m, extensionId: c.extensionId}))));

  constructor() {
    // login and logout don't reload the page. This service may start after the login (with the first tile).
    effect(() => {
      const role = this.role();
      if (role === this.loadedFor) {
        return;
      }
      this.loadedFor = role;
      untracked(() => this.reload().catch(console.error));
    });
  }

  /**
   * The media actions of the placement, in the order of the extensions and their actions.
   */
  private mediaActionsAt(placement: UIActionPlacement): Signal<ClientExtensionAction[]> {
    return computed((): ClientExtensionAction[] =>
      this.configs().flatMap(c => c.actions
        .filter((a): a is UIMediaActionDTO => a.target === 'media' && a.placements[placement] !== undefined)
        .map(a => ({...a, extensionId: c.extensionId}))));
  }

  /**
   * The sections of the placement, in the order of the extensions and their sections.
   */
  private sectionsAt(placement: UISectionPlacement): Signal<ClientExtensionSection[]> {
    return computed((): ClientExtensionSection[] =>
      // a page cached from before sections has none
      this.configs().flatMap(c => (c.sections ?? [])
        .filter(s => s.placements[placement] !== undefined)
        .map(s => ({...s, extensionId: c.extensionId, key: c.extensionId + '/' + s.id}))));
  }

  /** The page, if the user may open it. */
  public findPage(extensionId: string | undefined, pageId: string | undefined): ClientExtensionPage | undefined {
    return this.pages().find(p => p.extensionId === extensionId && p.id === pageId);
  }

  /** Resolves once the user's UI config is there (or failed to load). */
  public async whenReady(): Promise<void> {
    await firstValueFrom(toObservable(this.ready, {injector: this.injector}).pipe(filter(r => r)));
  }

  public async reload(): Promise<void> {
    const role = this.role();
    if (!Config.Extensions.enabled) {
      this.configsRole.set(role);
      return;
    }
    const id = ++this.requestId;
    let configs: UIExtensionDTO[] | null = null;
    let failed = false;
    try {
      configs = await this.networkService.getJson<UIExtensionDTO[]>('/extensions/ui-config');
    } catch (e) {
      console.error(e);
      failed = true;
    }
    // a later request (e.g. login right after logout) wins
    if (id === this.requestId) {
      this.configs.set(configs ?? []);
      this.loadFailed.set(failed);
      this.configsRole.set(role);
    }
  }
}
