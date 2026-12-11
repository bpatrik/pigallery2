import {Component, computed, inject, input, output} from '@angular/core';
import {ExtensionService} from '../extension.service';
import type {ClientExtensionAction} from '../extension.service';
import {ExtensionActionHelper, ExtensionActionRow} from '../extension-action.helper';
import {ActionIconComponent} from '../action-icon/action-icon.component';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';

/**
 * The buttons (and indicators) of extensions' actions in the lightbox's info panel, for the media it shows.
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
  /** A click on the button of an action. */
  readonly action = output<ClientExtensionAction>();
  // the actions whose `when` matches the media and the role
  readonly rows = computed((): ExtensionActionRow[] =>
    ExtensionActionHelper.rows('infoPanel', this.extensionService.infoPanelActions(), this.media(), this.authService.user()?.role));
}
