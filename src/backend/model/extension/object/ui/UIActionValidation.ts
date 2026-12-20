import {
  IClientMediaFields,
  UIActionAfter,
  UIActionPlacement,
  UIActionPlacements,
  UIActionTarget,
  UIFormDTO,
  UIFormField,
  UIGalleryActionPlacement,
  UIGalleryActionPlacements
} from '../../../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {UIAction, UIGalleryAction, UIMediaAction} from '../../IExtension';
import {ExtensionActionUtils} from '../../../../../common/ExtensionActionUtils';
import {GALLERY_VIEWS, isOptional, isString, UIValidation} from './UIValidation';

const PLACEMENTS: UIActionPlacement[] = ['mediaTile', 'lightbox', 'infoPanel'];
const GALLERY_PLACEMENTS: UIGalleryActionPlacement[] = ['galleryNavbar'];
const TARGETS: UIActionTarget[] = ['media', 'gallery'];
const AFTER: UIActionAfter[] = ['none', 'reloadContent', 'reloadSite'];
const FORM_FIELDS: IClientMediaFields[] = ['title', 'caption', 'cameraData', 'positionData', 'faces', 'keywords', 'size',
  'creationDate', 'creationDateOffset', 'bitRate', 'duration', 'fileSize', 'fps'];
const FIELD_TYPES: UIFormField['type'][] = ['string', 'number', 'boolean'];
/**
 * Checks the actions that extensions add (see UIExtension.addAction), with the checks all UI contributions share
 * from {@link UIValidation}. Not part of the extension API.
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
    return UIValidation.unknownPlacements(action?.placements, action?.target === 'gallery' ? GALLERY_PLACEMENTS : PLACEMENTS);
  }

  /**
   * The placements of a valid gallery action without the unknown ones, as a copy with only the known options.
   */
  public static knownGalleryPlacements(placements: UIGalleryActionPlacements): UIGalleryActionPlacements {
    const known: UIGalleryActionPlacements = {};
    if (placements.galleryNavbar) {
      known.galleryNavbar = {views: placements.galleryNavbar.views ? [...placements.galleryNavbar.views] : undefined};
    }
    return known;
  }

  /**
   * The placements of a valid media action without the unknown ones, as a copy with only the known options.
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
      known.infoPanel = {after: placements.infoPanel.after};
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
    if (!UIValidation.isId(action.id)) {
      return 'id must be a non-empty string of letters, digits, - and _';
    }
    if (existing.some(a => a.id === action.id)) {
      return 'an action with this id already exists';
    }
    if (!isString(action.label) || action.label.trim() === '') {
      return 'label must be a non-empty string';
    }
    const iconError = UIValidation.validateIcon(action.svgIcon);
    if (iconError) {
      return iconError;
    }
    if (!TARGETS.includes(action.target)) {
      return 'target must be one of ' + TARGETS.map(t => `'${t}'`).join(', ');
    }
    if (action.target === 'gallery') {
      return UIActionValidation.validateGalleryPlacements(action) ?? UIActionValidation.validateGalleryWhen(action) ??
        (action.action === undefined ? null : UIActionValidation.validateAction(action.action) ?? UIActionValidation.validateGalleryRun(action.action));
    }
    return UIActionValidation.validatePlacements(action) ?? UIValidation.validateWhen(action.when) ??
      (action.action === undefined ? null : UIActionValidation.validateAction(action.action));
  }

  private static validateGalleryPlacements(action: UIGalleryAction<unknown>): string | null {
    const error = UIValidation.validatePlacements(action.placements, GALLERY_PLACEMENTS, '{galleryNavbar: {}}');
    if (error) {
      return error;
    }
    if (!isOptional(action.placements.galleryNavbar?.views, v => Array.isArray(v) && v.length > 0 && v.every(view => GALLERY_VIEWS.includes(view)))) {
      return 'placements.galleryNavbar.views must be a non-empty list of ' + GALLERY_VIEWS.join(', ');
    }
    return null;
  }

  private static validateGalleryWhen(action: UIGalleryAction<unknown>): string | null {
    const error = UIValidation.validateWhen(action.when);
    if (error) {
      return error;
    }
    const when = action.when as Record<string, unknown> | undefined;
    if (when && ['media', 'metadata', 'fileExtensions'].some(k => when[k] !== undefined)) {
      return 'when.media, when.metadata and when.fileExtensions are about one media: a gallery action only has when.minRole';
    }
    return null;
  }

  private static validateGalleryRun(action: NonNullable<UIGalleryAction<unknown>['action']>): string | null {
    if ((action as { invalidateDirectory?: unknown }).invalidateDirectory !== undefined) {
      return 'action.invalidateDirectory is only for media actions';
    }
    if (action.form && 'fields' in action.form && action.form.fields !== undefined) {
      return 'action.form.fields are the metadata of one media: a gallery action\'s form only has customFields';
    }
    return null;
  }

  private static validatePlacements(action: UIMediaAction<unknown>): string | null {
    if ('alwaysVisible' in action) {
      return 'alwaysVisible was replaced by placements.mediaTile.show and placements.lightbox.smallScreen / bigScreen';
    }
    const error = UIValidation.validatePlacements(action.placements, PLACEMENTS, '{mediaTile: {}}');
    if (error) {
      return error;
    }
    const placements = action.placements;
    if (!isOptional(placements.mediaTile?.show, s => s === 'hover' || s === 'always')) {
      return 'placements.mediaTile.show must be \'hover\' or \'always\'';
    }
    if (!isOptional(placements.infoPanel?.after, r => ExtensionActionUtils.infoPanelRows.includes(r))) {
      return 'placements.infoPanel.after must be one of ' + ExtensionActionUtils.infoPanelRows.join(', ');
    }
    for (const size of ['smallScreen', 'bigScreen'] as const) {
      if (!isOptional(placements.lightbox?.[size], s => s === 'menu' || s === 'topBar')) {
        return `placements.lightbox.${size} must be 'menu' or 'topBar'`;
      }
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
