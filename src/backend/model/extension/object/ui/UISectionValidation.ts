import {
  UIGallerySectionPosition,
  UIGalleryView,
  UILightboxSectionPosition,
  UISectionPlacement,
  UISectionPlacements
} from '../../../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {UISection} from '../../IExtension';
import {isOptional, UIValidation} from './UIValidation';
import {ExtensionActionUtils} from '../../../../../common/ExtensionActionUtils';

const PLACEMENTS: UISectionPlacement[] = ['gallery', 'infoPanel', 'lightbox'];
// the places that show one media: `when.media` and `when.metadata` only apply there
const MEDIA_PLACEMENTS: UISectionPlacement[] = ['infoPanel', 'lightbox'];
const GALLERY_POSITIONS: UIGallerySectionPosition[] = ['aboveFolders', 'belowFolders', 'abovePhotos'];
const GALLERY_VIEWS: UIGalleryView[] = ['root', 'folder', 'search'];
const LIGHTBOX_POSITIONS: UILightboxSectionPosition[] = ['caption'];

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
   * True if `when` filters by media, but the section is in no place that shows one media: the filter never applies.
   */
  public static ignoresMediaFilter(section: UISection): boolean {
    return (section.when?.media !== undefined || (section.when?.metadata?.length ?? 0) > 0) &&
      !MEDIA_PLACEMENTS.some(p => section.placements[p] !== undefined);
  }

  /**
   * The placements of a valid section without the unknown ones, as a copy with only the known options.
   */
  public static knownPlacements(placements: UISectionPlacements): UISectionPlacements {
    const known: UISectionPlacements = {};
    if (placements.gallery) {
      known.gallery = {position: placements.gallery.position, views: placements.gallery.views ? [...placements.gallery.views] : undefined};
    }
    if (placements.infoPanel) {
      known.infoPanel = {after: placements.infoPanel.after};
    }
    if (placements.lightbox) {
      known.lightbox = {position: placements.lightbox.position};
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
    return null;
  }
}
