import {MediaDTO} from '../../../../common/entities/MediaDTO';
import {UserRoles} from '../../../../common/entities/UserDTO';
import {ExtensionActionUtils} from '../../../../common/ExtensionActionUtils';
import {
  UIActionPlacement,
  UIGalleryActionRequestBody,
  UIGallerySectionData
} from '../../../../common/entities/extension/IClientUIConfig';
import {Utils} from '../../../../common/Utils';
import {ContentWrapperWithError} from '../../../../common/entities/ContentWrapper';
import type {ClientExtensionAction, ClientExtensionGalleryAction, ClientExtensionSection} from './extension.service';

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
   * The gallery page of the content, as the gallery sections and the gallery actions get it; null while no folder or search is open.
   */
  galleryContent: (content: ContentWrapperWithError | null | undefined): UIGallerySectionData | null => {
    if (content?.searchResult) {
      const r = content.searchResult;
      return {view: 'search', directory: null, searchQuery: r.searchQuery, media: r.media ?? [], directories: r.directories ?? [], metaFiles: r.metaFile ?? []};
    }
    const dir = content?.directory;
    if (!dir) {
      return null;
    }
    // relative to the media folder with '/', '' for the root (it comes as './' and '.', or '.' and '')
    const directory = Utils.concatUrls(dir.path, dir.name).split('/').filter(s => s !== '' && s !== '.').join('/');
    return {
      view: directory === '' ? 'root' : 'folder', directory, searchQuery: null,
      media: dir.media ?? [], directories: dir.directories ?? [], metaFiles: dir.metaFile ?? []
    };
  },

  /**
   * The gallery actions of the bar for the open page and the role, in their order. None while no folder or search is open.
   */
  galleryNavbarActions: (actions: ClientExtensionGalleryAction[], content: UIGallerySectionData | null, role: UserRoles | undefined): ClientExtensionGalleryAction[] =>
    !content ? [] : actions.filter(a => (a.placements.galleryNavbar?.views ?? [content.view]).includes(content.view) &&
      ExtensionActionUtils.matchesRole(a.when, role)),

  /**
   * What the route of a gallery action gets: the folder or the search of the page, and the data of the popup.
   */
  galleryRequestBody: (content: UIGallerySectionData, data: unknown): UIGalleryActionRequestBody =>
    content.searchQuery ? {searchQuery: content.searchQuery, data} : {directory: content.directory ?? '', data},

  /**
   * The sections about one media (in the info panel or the lightbox) whose `when` matches the media and the role. None without a media.
   */
  mediaSections: (sections: ClientExtensionSection[], media: MediaDTO | null | undefined, role: UserRoles | undefined): ClientExtensionSection[] =>
    !media ? [] : sections.filter(s => ExtensionActionUtils.matchesWhen(s.when, media, role))
};
