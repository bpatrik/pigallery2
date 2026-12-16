import {MediaDTO} from '../../../../common/entities/MediaDTO';
import {UserRoles} from '../../../../common/entities/UserDTO';
import {ExtensionActionUtils} from '../../../../common/ExtensionActionUtils';
import {UIActionPlacement} from '../../../../common/entities/extension/IClientUIConfig';
import type {ClientExtensionAction, ClientExtensionSection} from './extension.service';

/**
 * An action as a button (or an indicator) shows it in one place.
 */
export interface ExtensionActionRow {
  action: ClientExtensionAction;
  /** Unique across the extensions, for `track`. */
  key: string;
  /** False for an indicator (no `action`). */
  clickable: boolean;
  /** On a tile (`mediaTile`): shown also without hover (`show: 'always'`). False in the other places. */
  pinned: boolean;
}

export const ExtensionActionHelper = {
  /**
   * The actions of a place whose `when` matches the media and the role, in their order. None without a media.
   */
  rows: (placement: UIActionPlacement, actions: ClientExtensionAction[], media: MediaDTO | null | undefined,
         role: UserRoles | undefined): ExtensionActionRow[] =>
    !media ? [] : actions
      .filter(action => ExtensionActionUtils.matchesWhen(action.when, media, role))
      .map(action => ({
        action, key: action.extensionId + '/' + action.id, clickable: !!action.action, pinned: placement === 'mediaTile' && action.placements.mediaTile?.show === 'always'
      })),

  /**
   * The sections about one media (in the info panel or the lightbox) whose `when` matches the media and the role. None without a media.
   */
  mediaSections: (sections: ClientExtensionSection[], media: MediaDTO | null | undefined, role: UserRoles | undefined): ClientExtensionSection[] =>
    !media ? [] : sections.filter(s => ExtensionActionUtils.matchesWhen(s.when, media, role))
};
