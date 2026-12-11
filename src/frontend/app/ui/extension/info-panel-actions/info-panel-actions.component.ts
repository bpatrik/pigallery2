import {Component, computed, inject, input, output} from '@angular/core';
import {ExtensionService} from '../extension.service';
import type {ClientExtensionAction} from '../extension.service';
import {ExtensionActionHelper, ExtensionActionRow} from '../extension-action.helper';
import {ActionIconComponent} from '../action-icon/action-icon.component';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {UIInfoPanelRow} from '../../../../../common/entities/extension/IClientUIConfig';
import {ExtensionActionUtils} from '../../../../../common/ExtensionActionUtils';

/**
 * The buttons (and indicators) of extensions' actions in one place of the lightbox's info panel, for the media it shows:
 * at its top, or after one of its rows. The panel puts one of these at its top and one after each row it shows.
 */
@Component({
  selector: 'app-extension-info-panel-actions',
  templateUrl: './info-panel-actions.component.html',
  styleUrl: './info-panel-actions.component.css',
  imports: [ActionIconComponent]
})
export class InfoPanelActionsComponent {
  private extensionService = inject(ExtensionService);
  private authService = inject(AuthenticationService);

  readonly media = input.required<MediaDTO>();
  /** The rows the panel shows for the media, in their order. */
  readonly rows = input.required<UIInfoPanelRow[]>();
  /** The row these buttons come after; null for the top of the panel. */
  readonly after = input<UIInfoPanelRow | null>(null);
  /** A click on the button of an action. */
  readonly action = output<ClientExtensionAction>();
  // the actions of this place whose `when` matches the media and the role
  readonly buttons = computed((): ExtensionActionRow[] => {
    const shown = this.rows();
    const here = this.extensionService.infoPanelActions().filter(a => InfoPanelActionsComponent.place(a.placements.infoPanel?.after, shown) === this.after());
    return ExtensionActionHelper.rows('infoPanel', here, this.media(), this.authService.user()?.role);
  });

  /**
   * Where a button that asked for `after` shows: after that row, or after the closest row above it that the media has;
   * null for the top of the panel.
   */
  private static place(after: UIInfoPanelRow | undefined, shown: UIInfoPanelRow[]): UIInfoPanelRow | null {
    if (!after) {
      return null;
    }
    const order = ExtensionActionUtils.infoPanelRows;
    return shown.filter(row => order.indexOf(row) <= order.indexOf(after)).pop() ?? null;
  }
}
