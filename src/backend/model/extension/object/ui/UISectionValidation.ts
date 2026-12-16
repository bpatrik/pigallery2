import {
  UIGallerySectionPosition,
  UIGalleryView,
  UILightboxSectionPosition,
  UIMediaContentPlacements,
  UIMediaContentTrigger,
  UIMediaSectionPlacements,
  UIMediaTileSectionPosition,
  UISectionPlacement,
  UISectionPlacements
} from '../../../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {UISection} from '../../IExtension';
import {isOptional, UIValidation} from './UIValidation';
import {ExtensionActionUtils} from '../../../../../common/ExtensionActionUtils';

const PLACEMENTS: UISectionPlacement[] = ['gallery', 'infoPanel', 'lightbox', 'mediaTile', 'lightboxContent', 'mediaTileContent'];
// next to one media, and in its place: their elements get other environments
const MEDIA_PLACEMENTS: UISectionPlacement[] = ['infoPanel', 'lightbox', 'mediaTile'];
const CONTENT_PLACEMENTS: ('lightboxContent' | 'mediaTileContent')[] = ['lightboxContent', 'mediaTileContent'];
const TRIGGERS: UIMediaContentTrigger[] = ['always', 'error'];
const GALLERY_POSITIONS: UIGallerySectionPosition[] = ['aboveFolders', 'belowFolders', 'abovePhotos'];
const GALLERY_VIEWS: UIGalleryView[] = ['root', 'folder', 'search'];
const LIGHTBOX_POSITIONS: UILightboxSectionPosition[] = ['caption'];
const TILE_POSITIONS: UIMediaTileSectionPosition[] = ['cover'];

/**
 * Checks the sections that extensions add (see UIExtension.addSection), with the checks all UI contributions share
 * from {@link UIValidation}. Not part of the extension API.
 */
export class UISectionValidation {

  /**
   * The role a section needs: `User` by default, so sharing links don't see it.
   */
  public static minRole(section: UISection): UserRoles {
    return section.when?.minRole ?? UserRoles.User;
  }

  /**
   * The placements of the section that this version doesn't know (e.g. of a later version): they are dropped with a warning.
   */
  public static unknownPlacements(section: UISection): string[] {
    return UIValidation.unknownPlacements(section?.placements, PLACEMENTS);
  }

  /**
   * True if `when` filters by media, but the section is in the gallery: the filter never applies there (it shows many).
   */
  public static ignoresMediaFilter(section: UISection): boolean {
    return (section.when?.media !== undefined || (section.when?.metadata?.length ?? 0) > 0 || section.when?.fileExtensions !== undefined) &&
      section.placements.gallery !== undefined;
  }

  /**
   * The placements of a valid section without the unknown ones, as a copy with only the known options.
   */
  public static knownPlacements(placements: UISectionPlacements): UISectionPlacements {
    if (placements.gallery) {
      const gallery = placements.gallery;
      return {gallery: {position: gallery.position, views: gallery.views ? [...gallery.views] : undefined}};
    }
    if (placements.lightboxContent || placements.mediaTileContent) {
      const content: UIMediaContentPlacements = {};
      for (const p of CONTENT_PLACEMENTS) {
        const placement = placements[p];
        if (placement) {
          content[p] = {on: placement.on};
        }
      }
      return content;
    }
    const known: UIMediaSectionPlacements = {};
    if (placements.infoPanel) {
      known.infoPanel = {after: placements.infoPanel.after};
    }
    if (placements.lightbox) {
      known.lightbox = {position: placements.lightbox.position};
    }
    if (placements.mediaTile) {
      known.mediaTile = {show: placements.mediaTile.show, position: placements.mediaTile.position};
    }
    return known;
  }

  /**
   * Why the section is invalid, or null if it is valid.
   * Its element is checked by UIExtension: only it knows the client elements.
   */
  public static validate(section: UISection, existing: UISection[]): string | null {
    if (!section || typeof section !== 'object') {
      return 'the section is not an object';
    }
    if (!UIValidation.isId(section.id)) {
      return 'id must be a non-empty string of letters, digits, - and _';
    }
    if (existing.some(s => s.id === section.id)) {
      return 'a section with this id already exists';
    }
    return UISectionValidation.validatePlacements(section.placements) ?? UIValidation.validateWhen(section.when);
  }

  private static validatePlacements(placements: UISectionPlacements): string | null {
    const error = UIValidation.validatePlacements(placements, PLACEMENTS, '{gallery: {}}');
    if (error) {
      return error;
    }
    const has = (list: UISectionPlacement[]): boolean => list.some(p => placements[p] !== undefined);
    // the elements get other data in the gallery than about one media: one element can't serve both
    if (placements.gallery !== undefined && (has(MEDIA_PLACEMENTS) || has(CONTENT_PLACEMENTS))) {
      return 'placements.gallery can\'t be combined with infoPanel, lightbox, mediaTile, lightboxContent or mediaTileContent ' +
        '(their elements get other data): add two sections';
    }
    // an element that shows the media itself gets another environment than one next to it
    if (has(CONTENT_PLACEMENTS) && has(MEDIA_PLACEMENTS)) {
      return 'placements.lightboxContent and mediaTileContent can\'t be combined with infoPanel, lightbox or mediaTile ' +
        '(their elements get another environment): add two sections';
    }
    for (const p of CONTENT_PLACEMENTS) {
      if (!isOptional(placements[p], c => TRIGGERS.includes(c.on))) {
        return `placements.${p}.on must be 'always' or 'error'`;
      }
    }
    if (!isOptional(placements.gallery?.position, p => GALLERY_POSITIONS.includes(p))) {
      return 'placements.gallery.position must be one of ' + GALLERY_POSITIONS.join(', ');
    }
    if (!isOptional(placements.gallery?.views, v => Array.isArray(v) && v.length > 0 && v.every(view => GALLERY_VIEWS.includes(view)))) {
      return 'placements.gallery.views must be a non-empty list of ' + GALLERY_VIEWS.join(', ');
    }
    if (!isOptional(placements.infoPanel?.after, r => ExtensionActionUtils.infoPanelRows.includes(r))) {
      return 'placements.infoPanel.after must be one of ' + ExtensionActionUtils.infoPanelRows.join(', ');
    }
    if (!isOptional(placements.lightbox?.position, p => LIGHTBOX_POSITIONS.includes(p))) {
      return 'placements.lightbox.position must be one of ' + LIGHTBOX_POSITIONS.join(', ');
    }
    if (!isOptional(placements.mediaTile?.show, s => s === 'hover' || s === 'always')) {
      return 'placements.mediaTile.show must be \'hover\' or \'always\'';
    }
    if (!isOptional(placements.mediaTile?.position, p => TILE_POSITIONS.includes(p))) {
      return 'placements.mediaTile.position must be one of ' + TILE_POSITIONS.join(', ');
    }
    return null;
  }
}
