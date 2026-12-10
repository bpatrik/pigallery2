import {
  IClientMediaFields,
  MetadataFilterComparator,
  UIActionAfter,
  UIActionPlacement,
  UIActionPlacements,
  UIFormDTO,
  UIFormField,
  UIWhen
} from '../../../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {UIAction} from '../../IExtension';
import {ExtensionActionUtils} from '../../../../../common/ExtensionActionUtils';
import {Utils} from '../../../../../common/Utils';

const PLACEMENTS: UIActionPlacement[] = ['mediaTile', 'lightbox', 'infoPanel'];
const AFTER: UIActionAfter[] = ['none', 'reloadContent', 'reloadSite'];
const COMPARATORS: MetadataFilterComparator[] = ['>=', '<=', '==', 'contains', '!contains'];
const FORM_FIELDS: IClientMediaFields[] = ['title', 'caption', 'cameraData', 'positionData', 'faces', 'keywords', 'size',
  'creationDate', 'creationDateOffset', 'bitRate', 'duration', 'fileSize', 'fps'];
const FIELD_TYPES: UIFormField['type'][] = ['string', 'number', 'boolean'];
const ID = /^[A-Za-z0-9_-]+$/;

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
 * Checks the actions that extensions add (see UIExtension.addAction). Not part of the extension API.
 */
export class UIActionValidation {

  /**
   * The role an action needs.
   */
  public static minRole(action: UIAction<unknown>): UserRoles {
    return action.when?.minRole ?? ExtensionActionUtils.defaultMinRole(!!action.action);
  }

  /**
   * The placements of the action that this version doesn't know (e.g. of a later version): they are dropped with a warning.
   */
  public static unknownPlacements(action: UIAction<unknown>): string[] {
    return isPlainObject(action?.placements) ?
      Object.keys(action.placements).filter(p => !PLACEMENTS.includes(p as UIActionPlacement)) : [];
  }

  /**
   * The placements of a valid action without the unknown ones, as a copy with only the known options.
   */
  public static knownPlacements(placements: UIActionPlacements): UIActionPlacements {
    const known: UIActionPlacements = {};
    if (placements.mediaTile) {
      known.mediaTile = {show: placements.mediaTile.show};
    }
    if (placements.lightbox) {
      known.lightbox = {smallScreen: placements.lightbox.smallScreen, bigScreen: placements.lightbox.bigScreen};
    }
    if (placements.infoPanel) {
      known.infoPanel = {};
    }
    return known;
  }

  /**
   * Why the action is invalid, or null if it is valid.
   * Its element is checked by UIExtension: only it knows the client elements.
   */
  public static validate(action: UIAction<unknown>, existing: UIAction<unknown>[]): string | null {
    if (!action || typeof action !== 'object') {
      return 'the action is not an object';
    }
    if (!isString(action.id) || !ID.test(action.id)) {
      return 'id must be a non-empty string of letters, digits, - and _';
    }
    if (existing.some(a => a.id === action.id)) {
      return 'an action with this id already exists';
    }
    if (!isString(action.label) || action.label.trim() === '') {
      return 'label must be a non-empty string';
    }
    if (!action.svgIcon || !isString(action.svgIcon.items) || !isOptional(action.svgIcon.viewBox, isString)) {
      return 'svgIcon must be {viewBox?: string, items: string}';
    }
    if (action.target !== 'media') {
      return 'target must be \'media\'';
    }
    return UIActionValidation.validatePlacements(action) ?? UIActionValidation.validateWhen(action.when) ??
      (action.action === undefined ? null : UIActionValidation.validateAction(action.action));
  }

  private static validatePlacements(action: UIAction<unknown>): string | null {
    if ('alwaysVisible' in action) {
      return 'alwaysVisible was replaced by placements.mediaTile.show and placements.lightbox.smallScreen / bigScreen';
    }
    const placements = action.placements;
    // the unknown ones (e.g. of a later version) are dropped, see unknownPlacements(): one known placement is enough
    if (!isPlainObject(placements) || !PLACEMENTS.some(p => placements[p] !== undefined)) {
      return 'placements must be an object with at least one of ' + PLACEMENTS.join(', ') + ', e.g. {mediaTile: {}}';
    }
    for (const p of PLACEMENTS) {
      if (!isOptional(placements[p], isPlainObject)) {
        return `placements.${p} must be an object, e.g. {}`;
      }
    }
    if (!isOptional(placements.mediaTile?.show, s => s === 'hover' || s === 'always')) {
      return 'placements.mediaTile.show must be \'hover\' or \'always\'';
    }
    for (const size of ['smallScreen', 'bigScreen'] as const) {
      if (!isOptional(placements.lightbox?.[size], s => s === 'menu' || s === 'topBar')) {
        return `placements.lightbox.${size} must be 'menu' or 'topBar'`;
      }
    }
    return null;
  }

  private static validateWhen(when: UIWhen | undefined): string | null {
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
    return null;
  }

  private static validateAction(action: NonNullable<UIAction<unknown>['action']>): string | null {
    if (!action || typeof action !== 'object') {
      return 'action must be an object';
    }
    if (typeof action.handler !== 'function') {
      return 'action.handler must be a function';
    }
    if (!isOptional(action.after, a => AFTER.includes(a))) {
      return 'action.after must be one of ' + AFTER.join(', ');
    }
    if (!isOptional(action.invalidateDirectory, v => typeof v === 'boolean')) {
      return 'action.invalidateDirectory must be a boolean';
    }
    if (action.element !== undefined && action.form !== undefined) {
      return 'action.element and action.form can\'t be used together';
    }
    return action.form === undefined ? null : UIActionValidation.validateForm(action.form);
  }

  private static validateForm(form: UIFormDTO): string | null {
    if (!form || typeof form !== 'object') {
      return 'action.form must be an object';
    }
    if (![form.header, form.body, form.submitLabel].every(t => isOptional(t, isString))) {
      return 'action.form.header, body and submitLabel must be strings';
    }
    if (!isOptional(form.fields, f => Array.isArray(f) && f.every(n => FORM_FIELDS.includes(n)))) {
      return 'action.form.fields must be a list of ' + FORM_FIELDS.join(', ');
    }
    if (!isOptional(form.customFields, f => Array.isArray(f) && f.every(c =>
      !!c && isString(c.id) && c.id !== '' && isString(c.label) && FIELD_TYPES.includes(c.type)))) {
      return 'action.form.customFields must be a list of {id: string, label: string, type: ' + FIELD_TYPES.join(' | ') + '}';
    }
    const ids = (form.customFields ?? []).map(c => c.id);
    if (new Set(ids).size !== ids.length) {
      return 'action.form.customFields ids must be unique';
    }
    return null;
  }
}
