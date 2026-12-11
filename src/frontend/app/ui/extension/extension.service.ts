import {Injectable, Signal, computed, effect, inject, signal, untracked} from '@angular/core';
import {
  UIActionDTO,
  UIActionPlacement,
  UIClientModuleDTO,
  UIExtensionDTO,
  UISectionDTO,
  UISectionPlacement
} from '../../../../common/entities/extension/IClientUIConfig';
import {getInjectedUIExtensionConfigs, getInjectedUser} from '../../model/server-inject';
import {AuthenticationService} from '../../model/network/authentication.service';
import {NetworkService} from '../../model/network/network.service';
import {Config} from '../../../../common/config/public/Config';
import {UserRoles} from '../../../../common/entities/UserDTO';

/**
 * An action with the extension it belongs to.
 */
export interface ClientExtensionAction extends UIActionDTO {
  extensionId: string;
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

  // what the user may see; the server filters it by role
  private readonly configs = signal<UIExtensionDTO[]>(getInjectedUIExtensionConfigs() ?? []);
  private readonly role = computed(() => this.authService.user()?.role ?? null);
  // the role the actions were loaded for: the page brought those of the user it was opened by
  private loadedFor: UserRoles | null = getInjectedUser()?.role ?? null;
  private requestId = 0;

  /** The actions on media tiles, in the order of the extensions and their actions. */
  public readonly mediaTileActions = this.mediaActionsAt('mediaTile');
  /** The actions in the lightbox's top bar (its ☰ menu on small screens). */
  public readonly lightboxActions = this.mediaActionsAt('lightbox');
  /** The actions in the lightbox's info panel. */
  public readonly infoPanelActions = this.mediaActionsAt('infoPanel');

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
        .filter(a => a.target === 'media' && a.placements[placement] !== undefined)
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

  public async reload(): Promise<void> {
    if (!Config.Extensions.enabled) {
      return;
    }
    const id = ++this.requestId;
    const configs = await this.networkService.getJson<UIExtensionDTO[]>('/extensions/ui-config');
    // a later request (e.g. login right after logout) wins
    if (id === this.requestId) {
      this.configs.set(configs ?? []);
    }
  }
}
