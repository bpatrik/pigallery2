import * as fs from 'node:fs';
import * as path from 'node:path';
import {ExtensionObject} from './ExtensionObject';
import {
  IClientMediaFields,
  MetadataFilterComparator,
  UIActionAfter,
  UIActionDTO,
  UIActionPlacement,
  UIActionRunDTO,
  UIClientModuleDTO,
  UIFormDTO,
  UIFormField,
  UIWhen
} from '../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../common/entities/UserDTO';
import {ClientElementRef, IUIExtension, UIAction} from './IExtension';
import {ExtensionActionUtils} from '../../../common/ExtensionActionUtils';
import {ExpressRouterWrapper} from './ExpressRouterWrapper';
import {ProjectPath} from '../../ProjectPath';
import {Utils} from '../../../common/Utils';

const PLACEMENTS: UIActionPlacement[] = ['mediaTile'];
const AFTER: UIActionAfter[] = ['none', 'reloadContent', 'reloadSite'];
const COMPARATORS: MetadataFilterComparator[] = ['>=', '<=', '==', 'contains', '!contains'];
const FORM_FIELDS: IClientMediaFields[] = ['title', 'caption', 'cameraData', 'positionData', 'faces', 'keywords', 'size',
  'creationDate', 'creationDateOffset', 'bitRate', 'duration', 'fileSize', 'fps'];
const FIELD_TYPES: UIFormField['type'][] = ['string', 'number', 'boolean'];
const ID = /^[A-Za-z0-9_-]+$/;
const MODULE_FILE = /\.m?js$/;

/** A client module, element or a folder of client assets, see addClientModule, addClientElement and addClientAssets. */
interface ClientFiles {
  kind: UIClientModuleDTO['kind'] | 'assets';
  /** Relative to the extension folder, with '/' separators and no trailing '/'. */
  path: string;
  minRole: UserRoles;
  /** Changes with the file, so the browser gets the new module after an update. */
  version: number;
}

const isString = (v: unknown): v is string => typeof v === 'string';
/** A module or an element: one JavaScript file, not a folder of assets. */
const isCode = (kind: ClientFiles['kind']): boolean => kind !== 'assets';
/** Tolerates a leading './' and trailing '/': './client/assets/' is 'client/assets'. */
const normalizeClientPath = (p: string): string => p.replace(/^\.\//, '').replace(/\/+$/, '');
// the types say what a valid value is, but it comes from an extension (maybe plain JS): check everything
const isOptional = <T>(v: T | undefined, check: (v: T) => boolean): boolean => v === undefined || check(v);
/** A path of client files: plain names with '/' separators (no '..'), and no dotfiles (e.g. .env). */
const isClientPath = (p: string): boolean => p.split('/').every(s => Utils.isPlainPathSegment(s) && !s.startsWith('.'));

export class UIExtension<C> implements IUIExtension<C> {
  /** The valid actions, in the order they were added. */
  public readonly actions: UIAction<unknown>[] = [];
  /** The valid client modules and assets folders, in the order they were added. */
  private readonly clientFiles: ClientFiles[] = [];
  private readonly routes: ExpressRouterWrapper;

  constructor(private readonly extensionObject: ExtensionObject<C>) {
    this.routes = new ExpressRouterWrapper(extensionObject.uiRouter, extensionObject.extensionId, extensionObject.Logger);
    // one route serves all client files of the extension; what a role may load is checked per request
    this.routes.get.clientFileResponse(this.folder, (file, role) => this.findClientFile(file, role));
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
    if (action.element !== undefined && action.form !== undefined) {
      return 'action.element and action.form can\'t be used together';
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
      action: action.action ? UIExtension.toRunDTO(action.action) : undefined
    };
  }

  private static toRunDTO(run: NonNullable<UIAction<unknown>['action']>): UIActionRunDTO {
    const after = run.after ?? 'none';
    if (run.element !== undefined) {
      return {after, element: run.element.path};
    }
    const form = run.form;
    return {
      after,
      form: form ? {
        header: form.header,
        body: form.body,
        submitLabel: form.submitLabel,
        fields: form.fields ? [...form.fields] : undefined,
        customFields: form.customFields?.map(c => ({
          id: c.id, type: c.type, label: c.label, defaultValue: c.defaultValue, keepValue: c.keepValue, required: c.required
        }))
      } : undefined
    };
  }

  public addAction<D>(action: UIAction<D>): void {
    const a = action as UIAction<unknown>;
    const error = UIExtension.validate(a, this.actions) ?? this.validateElement(a);
    if (error) {
      this.extensionObject.Logger.error(`Skipping action ${isString(a?.id) ? a.id : ''}: ${error}`);
      return;
    }
    this.actions.push(a);
    if (a.action) {
      this.routes.post.actionResponse(a.id, UIExtension.minRole(a), a.action.invalidateDirectory !== false, a.action.handler);
    }
  }

  public addClientModule(relativePath: string, options?: { minRole?: UserRoles }): void {
    this.addClientFiles('module', relativePath, options);
  }

  public addClientElement(relativePath: string, options?: { minRole?: UserRoles }): ClientElementRef {
    this.addClientFiles('element', relativePath, options);
    // also for an invalid element: an action that uses it is then skipped, with its own log line
    return {path: isString(relativePath) ? normalizeClientPath(relativePath) : ''};
  }

  public addClientAssets(relativePath: string, options?: { minRole?: UserRoles }): void {
    this.addClientFiles('assets', relativePath, options);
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

  /**
   * The client modules and elements that a user with the role may load. None without a role (e.g. the login page).
   */
  public getModuleDTOs(role: UserRoles | undefined): UIClientModuleDTO[] {
    if (role === undefined) {
      return [];
    }
    return this.clientFiles.filter((c): c is ClientFiles & { kind: UIClientModuleDTO['kind'] } =>
      isCode(c.kind) && role >= c.minRole).map(c => ({
      kind: c.kind,
      path: c.path,
      url: ExtensionActionUtils.clientFilePath(this.extensionObject.extensionId, c.path) + '?v=' + c.version
    }));
  }

  /** The folder of the extension. */
  private get folder(): string {
    return path.join(ProjectPath.ExtensionFolder, this.extensionObject.folder);
  }

  private addClientFiles(kind: ClientFiles['kind'], relativePath: string, options: { minRole?: UserRoles } | undefined): void {
    const p = isString(relativePath) ? normalizeClientPath(relativePath) : relativePath;
    const error = this.validateClientFiles(kind, p, options);
    if (error) {
      this.extensionObject.Logger.error(`Skipping client ${kind} ${isString(relativePath) ? relativePath : ''}: ${error}`);
      return;
    }
    this.clientFiles.push({
      kind, path: p, minRole: options?.minRole ?? UserRoles.User,
      version: Math.floor(fs.statSync(path.join(this.folder, p)).mtimeMs)
    });
  }

  /**
   * Why the element of the action is invalid, or null if it is valid (or it has none).
   */
  private validateElement(action: UIAction<unknown>): string | null {
    // from a plain JS extension it may be anything
    const element = action.action?.element as Partial<ClientElementRef> | null | undefined;
    if (element === undefined) {
      return null;
    }
    const files = this.clientFiles.find(c => c.kind === 'element' && c.path === element?.path);
    if (!files) {
      return 'action.element must be what extension.ui.addClientElement() returned (for a valid element)';
    }
    if (UIExtension.minRole(action) < files.minRole) {
      return 'action.element: when.minRole of the action is lower than the minRole of its element, so some users could not open it';
    }
    return null;
  }

  /**
   * The requested file if the role may load it: a module or element by its path, any other file only inside an assets folder.
   * @param file - the requested path, relative to the extension folder
   * @param role - the role of the user who asks: only modules, elements and assets folders whose `minRole` it reaches count
   */
  private findClientFile(file: string, role: UserRoles): string | undefined {
    const allowed = this.clientFiles.some(c => role >= c.minRole &&
      (isCode(c.kind) ? file === c.path : file.startsWith(c.path + '/') && isClientPath(file)));
    return allowed ? file : undefined;
  }

  /**
   * Why the module, element or assets folder is invalid, or null if it is valid.
   */
  private validateClientFiles(kind: ClientFiles['kind'], p: string, options: { minRole?: UserRoles } | undefined): string | null {
    const code = isCode(kind);
    if (!isString(p)) {
      return 'the path must be a string';
    }
    if (p === '') {
      return 'the extension folder itself can\'t be served';
    }
    if (!isClientPath(p)) {
      return 'the path must be relative to the extension folder, with / separators and no empty, . or .. parts or dotfiles';
    }
    if (code && !MODULE_FILE.test(p)) {
      return `a client ${kind} must be a .js or .mjs file`;
    }
    if (!code && p === 'node_modules') {
      return 'node_modules can\'t be served as a whole: declare the folder of the library, e.g. node_modules/some-lib/dist';
    }
    // a file is either a module or an element
    if (this.clientFiles.some(c => isCode(c.kind) === code && c.path === p)) {
      return 'it was already added';
    }
    if (options !== undefined && (!options || typeof options !== 'object')) {
      return 'options must be an object';
    }
    if (!isOptional(options?.minRole, r => typeof r === 'number' && UserRoles[r] !== undefined)) {
      return 'options.minRole must be a UserRoles value';
    }
    let stat: fs.Stats;
    try {
      stat = fs.statSync(path.join(this.folder, p));
    } catch {
      return 'it does not exist';
    }
    return (code ? stat.isFile() : stat.isDirectory()) ? null : `it is not a ${code ? 'file' : 'folder'}`;
  }
}
