import * as fs from 'node:fs';
import * as path from 'node:path';
import {ExtensionObject} from '../ExtensionObject';
import {UIActionDTO, UIActionRunDTO, UIClientModuleDTO, UIPageDTO, UISectionDTO, UIFormDTO} from '../../../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {ClientElementRef, IUIExtension, UIAction, UIPage, UISection} from '../../IExtension';
import {ExtensionActionUtils} from '../../../../../common/ExtensionActionUtils';
import {UIRoutes} from './UIRoutes';
import {UIActionValidation} from './UIActionValidation';
import {UIPageValidation} from './UIPageValidation';
import {UISectionValidation} from './UISectionValidation';
import {isClientPath, isOptional, isString, isUserRole, normalizeClientPath, UIValidation} from './UIValidation';
import {ProjectPath} from '../../../../ProjectPath';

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

/** A module or an element: one JavaScript file, not a folder of assets. */
const isCode = (kind: ClientFiles['kind']): boolean => kind !== 'assets';

export class UIExtension<C> implements IUIExtension<C> {
  /** The valid actions, in the order they were added. */
  public readonly actions: UIAction<unknown>[] = [];
  /** The valid sections, in the order they were added. */
  public readonly sections: UISection[] = [];
  /** The valid pages, in the order they were added. */
  public readonly pages: UIPage[] = [];
  /** The valid client modules and assets folders, in the order they were added. */
  private readonly clientFiles: ClientFiles[] = [];
  private readonly routes: UIRoutes;

  constructor(private readonly extensionObject: ExtensionObject<C>) {
    this.routes = new UIRoutes(extensionObject.uiRouter, extensionObject.extensionId, extensionObject.Logger);
    // one route serves all client files of the extension; what a role may load is checked per request
    this.routes.clientFiles(this.folder, (file, role) => this.findClientFile(file, role));
  }

  /**
   * Only the fields the browser needs: no handler, nor anything else the extension put on the object.
   */
  private static toDTO(action: UIAction<unknown>): UIActionDTO {
    const base = {
      id: action.id,
      label: action.label,
      svgIcon: UIValidation.toIconDTO(action.svgIcon),
      action: action.action ? UIExtension.toRunDTO(action.action) : undefined
    };
    if (action.target === 'gallery') {
      return {
        ...base,
        target: action.target,
        placements: UIActionValidation.knownGalleryPlacements(action.placements),
        when: {minRole: UIActionValidation.minRole(action)}
      };
    }
    return {
      ...base,
      target: action.target,
      placements: UIActionValidation.knownPlacements(action.placements),
      when: UIValidation.toWhenDTO(action.when, UIActionValidation.minRole(action))
    };
  }

  private static toSectionDTO(section: UISection): UISectionDTO {
    return {
      id: section.id,
      element: section.element.path,
      placements: UISectionValidation.knownPlacements(section.placements),
      when: UIValidation.toWhenDTO(section.when, UISectionValidation.minRole(section))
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
        fields: (form as UIFormDTO).fields ? [...(form as UIFormDTO).fields!] : undefined,
        customFields: form.customFields?.map(c => ({
          id: c.id, type: c.type, label: c.label, defaultValue: c.defaultValue, keepValue: c.keepValue, required: c.required
        }))
      } : undefined
    };
  }

  public addAction<D>(action: UIAction<D>): void {
    const a = action as UIAction<unknown>;
    const error = UIActionValidation.validate(a, this.actions) ??
      (a.action?.element === undefined ? null : this.validateElement(a.action.element, UIActionValidation.minRole(a), 'action'));
    if (error) {
      this.extensionObject.Logger.error(`Skipping action ${isString(a?.id) ? a.id : ''}: ${error}`);
      return;
    }
    const unknown = UIActionValidation.unknownPlacements(a);
    if (unknown.length > 0) {
      this.extensionObject.Logger.warn(`Action ${a.id}: skipping the placements this version doesn't know: ${unknown.join(', ')}`);
    }
    // toDTO() sends only the known placements
    this.actions.push(a);
    if (a.target === 'gallery' && a.action) {
      this.routes.galleryAction(a.id, UIActionValidation.minRole(a), a.action.handler);
    } else if (a.target === 'media' && a.action) {
      this.routes.mediaAction(a.id, UIActionValidation.minRole(a), a.action.invalidateDirectory !== false, a.action.handler);
    }
  }

  public addSection(section: UISection): void {
    const error = UISectionValidation.validate(section, this.sections) ??
      this.validateElement(section.element, UISectionValidation.minRole(section), 'section');
    if (error) {
      this.extensionObject.Logger.error(`Skipping section ${isString(section?.id) ? section.id : ''}: ${error}`);
      return;
    }
    const unknown = UISectionValidation.unknownPlacements(section);
    if (unknown.length > 0) {
      this.extensionObject.Logger.warn(`Section ${section.id}: skipping the placements this version doesn't know: ${unknown.join(', ')}`);
    }
    if (UISectionValidation.ignoresMediaFilter(section)) {
      this.extensionObject.Logger.warn(`Section ${section.id}: when.media, when.metadata and when.fileExtensions don't apply in the gallery, only when.minRole`);
    }
    // toSectionDTO() sends only the known placements
    this.sections.push(section);
  }

  public addPage(page: UIPage): void {
    const error = UIPageValidation.validate(page, this.pages) ??
      this.validateElement(page.element, UIPageValidation.minRole(page), 'page');
    if (error) {
      this.extensionObject.Logger.error(`Skipping page ${isString(page?.id) ? page.id : ''}: ${error}`);
      return;
    }
    this.pages.push(page);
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
    return this.actions.filter(a => role >= UIActionValidation.minRole(a)).map(a => UIExtension.toDTO(a));
  }

  /**
   * The sections that a user with the role may see, as the browser gets them. None without a role (e.g. the login page).
   */
  public getSectionDTOs(role: UserRoles | undefined): UISectionDTO[] {
    if (role === undefined) {
      return [];
    }
    return this.sections.filter(s => role >= UISectionValidation.minRole(s)).map(s => UIExtension.toSectionDTO(s));
  }

  /**
   * The pages that a user with the role may open, as the browser gets them. None without a role (e.g. the login page).
   */
  public getPageDTOs(role: UserRoles | undefined): UIPageDTO[] {
    if (role === undefined) {
      return [];
    }
    return this.pages.filter(p => role >= UIPageValidation.minRole(p)).map(p => ({
      id: p.id,
      element: p.element.path,
      navLink: p.navLink ? {name: p.navLink.name, svgIcon: p.navLink.svgIcon && UIValidation.toIconDTO(p.navLink.svgIcon)} : undefined,
      when: {minRole: UIPageValidation.minRole(p)}
    }));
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

  /** The folder of the extension: its id is the folder name. */
  private get folder(): string {
    return path.join(ProjectPath.ExtensionFolder, this.extensionObject.extensionId);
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
   * Why the element of a UI contribution is invalid, or null if it is valid.
   * @param element - what the extension gave: from a plain JS extension it may be anything
   * @param minRole - the role the contribution needs: its users must reach the element's
   * @param owner - what the element belongs to, for the messages: `'action'` is `action.element`, `'section'` and `'page'` their `element`
   */
  private validateElement(element: unknown, minRole: UserRoles, owner: 'action' | 'section' | 'page'): string | null {
    const field = owner + '.element';
    const files = this.clientFiles.find(c => c.kind === 'element' && c.path === (element as Partial<ClientElementRef> | null)?.path);
    if (!files) {
      return field + ' must be what extension.ui.addClientElement() returned (for a valid element)';
    }
    if (minRole < files.minRole) {
      return field + ': when.minRole of the ' + owner + ' is lower than the minRole of its element, so some users could not open it';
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
    if (!isOptional(options?.minRole, isUserRole)) {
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
