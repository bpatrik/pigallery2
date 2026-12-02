import {ExtensionObject} from './ExtensionObject';
import {
  IClientMediaFields,
  MetadataFilterComparator,
  UIActionAfter,
  UIActionDTO,
  UIActionPlacement,
  UIFormDTO,
  UIFormField,
  UIWhen
} from '../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../common/entities/UserDTO';
import {IUIExtension, UIAction} from './IExtension';
import {ExtensionActionUtils} from '../../../common/ExtensionActionUtils';
import {ExpressRouterWrapper} from './ExpressRouterWrapper';

const PLACEMENTS: UIActionPlacement[] = ['mediaTile'];
const AFTER: UIActionAfter[] = ['none', 'reloadContent', 'reloadSite'];
const COMPARATORS: MetadataFilterComparator[] = ['>=', '<=', '==', 'contains', '!contains'];
const FORM_FIELDS: IClientMediaFields[] = ['title', 'caption', 'cameraData', 'positionData', 'faces', 'keywords', 'size',
  'creationDate', 'creationDateOffset', 'bitRate', 'duration', 'fileSize', 'fps'];
const FIELD_TYPES: UIFormField['type'][] = ['string', 'number', 'boolean'];
const ID = /^[A-Za-z0-9_-]+$/;

const isString = (v: unknown): v is string => typeof v === 'string';
// the types say what a valid value is, but it comes from an extension (maybe plain JS): check everything
const isOptional = <T>(v: T | undefined, check: (v: T) => boolean): boolean => v === undefined || check(v);

export class UIExtension<C> implements IUIExtension<C> {
  /** The valid actions, in the order they were added. */
  public readonly actions: UIAction<unknown>[] = [];
  private readonly routes: ExpressRouterWrapper;

  constructor(private readonly extensionObject: ExtensionObject<C>) {
    this.routes = new ExpressRouterWrapper(extensionObject.uiRouter, extensionObject.extensionId, extensionObject.Logger);
  }

  /**
   * The role an action needs.
   */
  private static minRole(action: UIAction<unknown>): UserRoles {
    return action.when?.minRole ?? ExtensionActionUtils.defaultMinRole(!!action.action);
  }

  /**
   * Why the action is invalid, or null if it is valid.
   */
  private static validate(action: UIAction<unknown>, existing: UIAction<unknown>[]): string | null {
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
    if (!Array.isArray(action.placements) || action.placements.length === 0 ||
      action.placements.some(p => !PLACEMENTS.includes(p))) {
      return 'placements must be a non-empty list of ' + PLACEMENTS.join(', ');
    }
    if (!isOptional(action.alwaysVisible, v => typeof v === 'boolean')) {
      return 'alwaysVisible must be a boolean';
    }
    return UIExtension.validateWhen(action.when) ??
      (action.action === undefined ? null : UIExtension.validateAction(action.action));
  }

  private static validateWhen(when: UIWhen | undefined): string | null {
    if (when === undefined) {
      return null;
    }
    if (!when || typeof when !== 'object') {
      return 'when must be an object';
    }
    if (!isOptional(when.minRole, r => typeof r === 'number' && UserRoles[r] !== undefined)) {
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
    return action.form === undefined ? null : UIExtension.validateForm(action.form);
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

  /**
   * Only the fields the browser needs: no handler, nor anything else the extension put on the object.
   */
  private static toDTO(action: UIAction<unknown>): UIActionDTO {
    const when = action.when;
    const form = action.action?.form;
    return {
      id: action.id,
      label: action.label,
      svgIcon: {viewBox: action.svgIcon.viewBox, items: action.svgIcon.items},
      target: action.target,
      placements: [...action.placements],
      when: {
        minRole: UIExtension.minRole(action),
        media: when?.media,
        metadata: when?.metadata?.map(f => ({field: f.field, comparator: f.comparator, value: f.value}))
      },
      alwaysVisible: action.alwaysVisible,
      action: action.action ? {
        after: action.action.after ?? 'none',
        form: form ? {
          header: form.header,
          body: form.body,
          submitLabel: form.submitLabel,
          fields: form.fields ? [...form.fields] : undefined,
          customFields: form.customFields?.map(c => ({
            id: c.id, type: c.type, label: c.label, defaultValue: c.defaultValue, keepValue: c.keepValue, required: c.required
          }))
        } : undefined
      } : undefined
    };
  }

  public addAction<D>(action: UIAction<D>): void {
    const a = action as UIAction<unknown>;
    const error = UIExtension.validate(a, this.actions);
    if (error) {
      this.extensionObject.Logger.error(`Skipping action ${isString(a?.id) ? a.id : ''}: ${error}`);
      return;
    }
    this.actions.push(a);
    if (a.action) {
      this.routes.post.actionResponse(a.id, UIExtension.minRole(a), a.action.invalidateDirectory !== false, a.action.handler);
    }
  }

  /**
   * Removed in 4.0, and from the types. An old extension that still calls it gets a log line, not a crash.
   */
  public addMediaButton(config?: { name?: unknown }): void {
    this.extensionObject.Logger.error('addMediaButton was removed in 4.0, use addAction. Skipping ' +
      (isString(config?.name) ? config.name : 'the button'));
  }

  /**
   * The actions that a user with the role may see, as the browser gets them. None without a role (e.g. the login page).
   */
  public getActionDTOs(role: UserRoles | undefined): UIActionDTO[] {
    if (role === undefined) {
      return [];
    }
    return this.actions.filter(a => role >= UIExtension.minRole(a)).map(a => UIExtension.toDTO(a));
  }
}
