import {Component, computed, inject, input, output} from '@angular/core';
import {ExtensionService} from '../extension.service';
import type {ClientExtensionAction, ClientExtensionSection} from '../extension.service';
import {ExtensionActionHelper, ExtensionActionRow} from '../extension-action.helper';
import {ActionIconComponent} from '../action-icon/action-icon.component';
import {SlotComponent} from '../slot/slot.component';
import {AuthenticationService} from '../../../model/network/authentication.service';
import {MediaDTO} from '../../../../../common/entities/MediaDTO';
import {UIInfoPanelRow, UIInfoPanelSectionEnvironment} from '../../../../../common/entities/extension/IClientUIConfig';
import {ExtensionActionUtils} from '../../../../../common/ExtensionActionUtils';
import {Media} from '../../gallery/Media';

/**
 * What extensions show in one place of the lightbox's info panel, for the media it shows: the buttons (and indicators)
 * of their actions, then their sections. A place is the top of the panel or the end of one of its rows:
 * the panel puts one of these at its top and one after each row it shows.
 */
@Component({
  selector: 'app-extension-info-panel-place',
  templateUrl: './info-panel-place.component.html',
  styleUrl: './info-panel-place.component.css',
  imports: [ActionIconComponent, SlotComponent]
})
export class InfoPanelPlaceComponent {
  // the size of the thumbnail the sections get: the smallest one
  private static readonly THUMBNAIL_SIZE = 1;
  private extensionService = inject(ExtensionService);
  private authService = inject(AuthenticationService);

  readonly media = input.required<MediaDTO>();
  /** The rows the panel shows for the media, in their order. */
  readonly rows = input.required<UIInfoPanelRow[]>();
  /** The row this place comes after; null for the top of the panel. */
  readonly after = input<UIInfoPanelRow | null>(null);
  /** A click on the button of an action. */
  readonly action = output<ClientExtensionAction>();

  // the actions of this place whose `when` matches the media and the role
  readonly buttons = computed((): ExtensionActionRow[] => {
    const shown = this.rows();
    const here = this.extensionService.infoPanelActions().filter(a => InfoPanelPlaceComponent.place(a.placements.infoPanel?.after, shown) === this.after());
    return ExtensionActionHelper.rows('infoPanel', here, this.media(), this.authService.user()?.role);
  });

  // the sections of this place whose `when` matches the media and the role
  readonly sections = computed((): ClientExtensionSection[] => {
    const shown = this.rows();
    const media = this.media();
    const role = this.authService.user()?.role;
    return this.extensionService.infoPanelSections().filter(s =>
      InfoPanelPlaceComponent.place(s.placements.infoPanel?.after, shown) === this.after() &&
      ExtensionActionUtils.matchesWhen(s.when, media, role));
  });

  // what the sections get: a new one only with a new media (next, previous or a reload)
  readonly environment = computed((): Omit<UIInfoPanelSectionEnvironment, 'root'> => {
    const media = this.media();
    return {media, thumbnailUrl: new Media(media, InfoPanelPlaceComponent.THUMBNAIL_SIZE, InfoPanelPlaceComponent.THUMBNAIL_SIZE).getThumbnailPath()};
  });

  /**
   * Where something that asked for `after` shows: after that row, or after the closest row above it that the media has;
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
