import {IClientSVGIconConfig, MetadataFilterComparator, UIGalleryView, UIWhen} from '../../../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {Utils} from '../../../../../common/Utils';

const COMPARATORS: MetadataFilterComparator[] = ['>=', '<=', '==', 'contains', '!contains'];
const ID = /^[A-Za-z0-9_-]+$/;
// a file extension without the dot, e.g. 'mkv' or 'tar.gz': letters (also accented), digits, '_' and '-'
const FILE_EXTENSION = /^[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)*$/u;
// the pages of the gallery, see UIGalleryView
export const GALLERY_VIEWS: readonly UIGalleryView[] = ['root', 'folder', 'search'];

// the types say what a valid value is, but it comes from an extension (maybe plain JS): check everything
export const isString = (v: unknown): v is string => typeof v === 'string';
export const isOptional = <T>(v: T | undefined, check: (v: T) => boolean): boolean => v === undefined || check(v);
export const isPlainObject = (v: unknown): v is object => !!v && typeof v === 'object' && !Array.isArray(v);
export const isUserRole = (r: unknown): boolean => typeof r === 'number' && UserRoles[r] !== undefined;
/** Tolerates a leading './' and trailing '/': './client/assets/' is 'client/assets'. */
export const normalizeClientPath = (p: string): string => p.replace(/^\.\//, '').replace(/\/+$/, '');
/** A path of client files: plain names with '/' separators (no '..'), and no dotfiles (e.g. .env). */
export const isClientPath = (p: string): boolean => p.split('/').every(s => Utils.isPlainPathSegment(s) && !s.startsWith('.'));

/**
 * The checks that every UI contribution of an extension shares (actions, and the later ones): its id, `when`
 * and `placements`. Not part of the extension API.
 */
export class UIValidation {

  /** An id of a UI contribution: letters, digits, '-' and '_'. */
  public static isId(id: unknown): id is string {
    return isString(id) && ID.test(id);
  }

  /** Why the icon is invalid, or null. */
  public static validateIcon(icon: IClientSVGIconConfig | null | undefined): string | null {
    return !icon || !isString(icon.items) || !isOptional(icon.viewBox, isString) ? 'svgIcon must be {viewBox?: string, items: string}' : null;
  }

  /** Only what the browser needs of the icon: anything else on it stays on the server. */
  public static toIconDTO({viewBox, items}: IClientSVGIconConfig): IClientSVGIconConfig {
    return {viewBox, items};
  }

  /**
   * The places this version doesn't know (e.g. of a later version): they are dropped with a warning.
   * @param placements - the `placements` the extension gave, maybe not even an object
   * @param known - the places this kind of contribution has
   */
  public static unknownPlacements(placements: unknown, known: readonly string[]): string[] {
    return isPlainObject(placements) ? Object.keys(placements).filter(p => !known.includes(p)) : [];
  }

  /**
   * Why `placements` is invalid, or null: it must be an object with at least one known place, and each known one an object.
   * The options of each place are checked by the caller.
   * @param placements - the `placements` the extension gave
   * @param known - the places this kind of contribution has
   * @param example - a valid value for the error message, e.g. '{mediaTile: {}}'
   */
  public static validatePlacements(placements: unknown, known: readonly string[], example: string): string | null {
    // the unknown ones (e.g. of a later version) are dropped, see unknownPlacements(): one known placement is enough
    if (!isPlainObject(placements) || !known.some(p => (placements as Record<string, unknown>)[p] !== undefined)) {
      return 'placements must be an object with at least one of ' + known.join(', ') + ', e.g. ' + example;
    }
    for (const p of known) {
      if (!isOptional((placements as Record<string, unknown>)[p], isPlainObject)) {
        return `placements.${p} must be an object, e.g. {}`;
      }
    }
    return null;
  }

  /**
   * Why `when` is invalid, or null if it is valid (or not set).
   */
  public static validateWhen(when: UIWhen | undefined): string | null {
    if (when === undefined) {
      return null;
    }
    if (!when || typeof when !== 'object') {
      return 'when must be an object';
    }
    if (!isOptional(when.minRole, isUserRole)) {
      return 'when.minRole must be a UserRoles value';
    }
    if (!isOptional(when.media, m => m === 'photo' || m === 'video')) {
      return 'when.media must be \'photo\' or \'video\'';
    }
    if (!isOptional(when.metadata, m => Array.isArray(m) && m.every(f =>
      !!f && isString(f.field) && COMPARATORS.includes(f.comparator) && (isString(f.value) || typeof f.value === 'number')))) {
      return 'when.metadata must be a list of {field: string, comparator: ' + COMPARATORS.join(' | ') + ', value: string | number}';
    }
    if (!isOptional(when.fileExtensions, e => Array.isArray(e) && e.length > 0 && e.every(x => isString(x) && FILE_EXTENSION.test(x)))) {
      return 'when.fileExtensions must be a non-empty list of file extensions without the dot, e.g. [\'mkv\']';
    }
    return null;
  }

  /**
   * `when` as the browser gets it: only its fields, with the role that the contribution needs.
   * @param when - a valid `when`, or none
   * @param minRole - the role it needs, with its default filled in
   */
  public static toWhenDTO(when: UIWhen | undefined, minRole: UserRoles): UIWhen {
    return {
      minRole,
      media: when?.media,
      metadata: when?.metadata?.map(f => ({field: f.field, comparator: f.comparator, value: f.value})),
      fileExtensions: when?.fileExtensions ? [...when.fileExtensions] : undefined
    };
  }
}
