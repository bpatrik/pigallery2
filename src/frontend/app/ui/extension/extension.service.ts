import {Injectable, computed, effect, inject, signal, untracked} from '@angular/core';
import {UIActionDTO, UIClientModuleDTO, UIExtensionDTO} from '../../../../common/entities/extension/IClientUIConfig';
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
  public readonly mediaTileActions = computed((): ClientExtensionAction[] =>
    this.configs().flatMap(c => c.actions
      .filter(a => a.target === 'media' && a.placements.includes('mediaTile'))
      .map(a => ({...a, extensionId: c.extensionId}))));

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
