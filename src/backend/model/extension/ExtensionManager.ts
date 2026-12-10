import {ProjectPath} from '../../ProjectPath';
import {Config} from '../../../common/config/private/Config';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {IObjectManager} from '../database/IObjectManager';
import {Logger} from '../../Logger';
import {IExtensionEvents, IServerExtension} from './IExtension';
import {Server} from '../../server';
import {ExtensionEvent} from './events/ExtensionEvent';
import * as express from 'express';
import {SQLConnection} from '../database/SQLConnection';
import {ExtensionObject} from './object/ExtensionObject';
import {ExtensionDecoratorObject} from './events/ExtensionDecorator';
import * as util from 'node:util';
import {ServerExtensionsEntryConfig} from '../../../common/config/private/subconfigs/ServerExtensionsConfig';
import {ExtensionConfigTemplateLoader} from './config/ExtensionConfigTemplateLoader';
import {UIExtensionDTO} from '../../../common/entities/extension/IClientUIConfig';
import {SessionContext} from '../SessionContext';
import {ExtensionAppVersion} from './install/ExtensionAppVersion';
import {ExtensionInstallResultDTO} from '../../../common/entities/extension/ExtensionInstallResultDTO';
import {EXTENSION_API_PATH} from './ExtensionApiPath';
import {ExtensionInstaller} from './install/ExtensionInstaller';

const exec = util.promisify((require('node:child_process') as typeof import('node:child_process')).exec);
const LOG_TAG = '[ExtensionManager]';

/** A running extension: its object, and the module whose init made it (its cleanUp runs on unload). */
interface LoadedExtension {
  object: ExtensionObject<unknown>;
  module: Partial<IServerExtension<unknown>>;
}

/**
 * Loads and unloads the extensions. An extension's id is its folder name: also its config key
 * (Config.Extensions.extensions) and the first segment of its urls (`<apiPath>/extension/<id>/`).
 */
export class ExtensionManager implements IObjectManager {

  /**
   * The manager that serves the extension REST API.
   * The app mounts the API only once (ObjectManagers creates a new manager on every reset), and this is where it goes.
   */
  private static active: ExtensionManager | null = null;
  private static mountedApps = new WeakSet<express.Express>();

  public readonly installer = new ExtensionInstaller();
  events!: IExtensionEvents; // set by initEvents(), which the constructor calls
  /** The running extensions, by id. */
  public readonly loaded = new Map<string, LoadedExtension>();
  /**
   * Picks the extension by the first segment of the url, so its id never goes through Express' path syntax,
   * and passes the request to its UI routes, then its own routes (both registered without the id).
   */
  private readonly dispatcher = express.Router().use('/:extensionId', (req, res, next) => {
    const extension = this.loaded.get(req.params['extensionId']);
    if (!extension) {
      return next();
    }
    const routers = [extension.object.uiRouter, extension.object.router];
    const step = (err?: unknown): void => {
      if (err && err !== 'router') {
        return next(err);
      }
      const router = routers.shift();
      if (!router) {
        return next();
      }
      router(req, res, step);
    };
    step();
  });

  constructor() {
    this.initEvents();
  }

  public async init(): Promise<void> {
    await this.unloadAll();
    this.initEvents();
    if (!Config.Extensions.enabled) {
      return;
    }
    ExtensionManager.active = this;
    const app = Server.instance?.app;
    if (app && !ExtensionManager.mountedApps.has(app)) {
      ExtensionManager.mountedApps.add(app);
      app.use(EXTENSION_API_PATH, (req, res, next) =>
        ExtensionManager.active ? ExtensionManager.active.handleRequest(req, res, next) : next());
    }
    await this.loadAll();
  }

  /**
   * Passes the request (relative to EXTENSION_API_PATH) to the routes of the extension its first segment names.
   * The routes of an unloaded extension are gone with its object.
   */
  public handleRequest(req: express.Request, res: express.Response, next: express.NextFunction): void {
    this.dispatcher(req, res, next);
  }

  public async cleanUp(): Promise<void> {
    // no check of Extensions.enabled: the extensions may have been switched off since they loaded
    this.initEvents(); // reset events
    await this.unloadAll();
    if (ExtensionManager.active === this) {
      ExtensionManager.active = null;
    }
  }

  /**
   * Installs an extension of the repository, also over an installed one (e.g. an update): the running one is
   * unloaded before its files change.
   * @param repositoryId - the id of the extension in the repository; it becomes the extension's id (its folder name)
   * @returns appVersionMismatch if the extension doesn't support the app version: it is installed, but not loaded
   */
  public async installExtension(repositoryId: string): Promise<ExtensionInstallResultDTO> {
    if (!Config.Extensions.enabled) {
      throw new Error('Extensions are disabled');
    }
    Logger.debug(LOG_TAG, `Installing extension with ID: ${repositoryId}`);

    const {id, zipPath} = await this.installer.download(repositoryId);
    await this.unload(id);
    this.installer.unpack(zipPath, id);
    ExtensionConfigTemplateLoader.Instance.loadSingleExtension(id, Config);
    await this.load(id);
    Logger.debug(LOG_TAG, `Extension ${id} installed successfully`);

    const result: ExtensionInstallResultDTO = {success: true};
    const check = ExtensionAppVersion.check(path.join(ProjectPath.ExtensionFolder, id), Config.Environment.appVersion);
    const extConf = Config.Extensions.extensions[id] as ServerExtensionsEntryConfig | undefined;
    if (!check.matches && !extConf?.ignoreAppVersion) {
      result.appVersionMismatch = {range: check.range ?? '', appVersion: Config.Environment.appVersion ?? ''};
    }
    return result;
  }

  /**
   * Unloads the extension and loads it again, with its current code and settings.
   * @param id - the extension id (its folder name and config key)
   */
  public async reloadExtension(id: string): Promise<void> {
    if (!Config.Extensions.enabled) {
      throw new Error('Extensions are disabled');
    }
    if (!Config.Extensions.extensions[id]) {
      throw new Error(`Extension ${id} not found in the configuration`);
    }
    Logger.debug(LOG_TAG, `Reloading extension ${id}`);
    await this.load(id);
    Logger.debug(LOG_TAG, `Extension ${id} reloaded successfully`);
  }

  /**
   * The settings that decide whether an extension loads, per id. See applyLoadSettings().
   */
  public static getLoadSettings(): Record<string, string> {
    const ret: Record<string, string> = {};
    for (const key of Config.Extensions.extensions.keys()) {
      const c = Config.Extensions.extensions[key] as ServerExtensionsEntryConfig;
      ret[key] = JSON.stringify({enabled: c.enabled, ignoreAppVersion: c.ignoreAppVersion});
    }
    return ret;
  }

  /**
   * Loads or unloads the extensions whose load settings changed since `before` (from getLoadSettings()),
   * so switching an extension on or off in the settings applies on save.
   */
  public async applyLoadSettings(before: Record<string, string>): Promise<void> {
    if (!Config.Extensions.enabled) {
      return;
    }
    const after = ExtensionManager.getLoadSettings();
    for (const key of Object.keys(after)) {
      if (before[key] === undefined || before[key] === after[key]) {
        continue;
      }
      try {
        await this.reloadExtension(key);
      } catch (err) {
        Logger.error(LOG_TAG, `Can't load or unload extension "${key}" after its settings changed:`, err);
        throw new Error(`The settings are saved, but extension "${key}" failed to load or unload: ${String(err)}`, {cause: err});
      }
    }
  }

  /**
   * Unloads the extension, removes its folder and its settings.
   * @param id - the extension id (its folder name and config key), from the request
   */
  public async deleteExtension(id: string): Promise<void> {
    if (!Config.Extensions.enabled) {
      throw new Error('Extensions are disabled');
    }
    Logger.debug(LOG_TAG, `Deleting extension ${id}`);
    await this.unload(id);
    await this.installer.remove(id);
    Logger.debug(LOG_TAG, `Extension ${id} deleted successfully`);
  }

  /**
   * The UI contributions that the user of the session may see (nothing without a session, e.g. on the login page).
   */
  getUIExtensionConfigs(session: SessionContext | undefined): UIExtensionDTO[] {
    const role = session?.user?.role;
    return [...this.loaded.values()].map(({object}) => object)
      .map(obj => ({extensionId: obj.extensionId, actions: obj.ui.getActionDTOs(role), modules: obj.ui.getModuleDTOs(role)}))
      .filter(dto => dto.actions.length > 0 || dto.modules.length > 0);
  }

  /**
   * Drops the modules of the extension folder (incl. its node_modules) from the require cache.
   * Native addons stay: Node can't load them twice.
   */
  private static clearRequireCache(extPath: string): void {
    const prefix = path.resolve(extPath) + path.sep;
    for (const key of Object.keys(require.cache)) {
      if (key.startsWith(prefix) && !key.endsWith('.node')) {
        delete require.cache[key];
      }
    }
  }

  private initEvents(): void {
    this.events = {
      gallery: {
        AlbumManager: {
          deleteAlbum: new ExtensionEvent()
        },
        MetadataLoader: {
          loadPhotoMetadata: new ExtensionEvent(),
          loadVideoMetadata: new ExtensionEvent()
        },
        CoverManager: {
          getCoverForDirectory: new ExtensionEvent(),
          getCoverForAlbum: new ExtensionEvent(),
        },
        ProjectedCacheManager: {
          invalidateDirectoryCache: new ExtensionEvent(),
          getCacheForDirectory: new ExtensionEvent()
        },
        DiskManager: {
          excludeDir: new ExtensionEvent(),
          scanDirectory: new ExtensionEvent()
        },
        ImageRenderer: {
          render: new ExtensionEvent()
        },
        VideoConverter: {
          convert: new ExtensionEvent()
        }
      }
    };
    ExtensionDecoratorObject.init(this.events);
  }

  /**
   * The object of an extension, which it gets in its init. Kept until the extension is unloaded.
   */
  private createExtensionObject(id: string, name: string, module: Partial<IServerExtension<unknown>>): ExtensionObject<unknown> {
    const object = new ExtensionObject<unknown>(id, name, this.events);
    this.loaded.set(id, {object, module});
    return object;
  }

  /**
   * Loads the extension: unloads it first if it runs, then runs the init of its server.js if it should load
   * (it is switched on and supports the app version).
   * @param id - the extension id (its folder name and config key)
   */
  private async load(id: string): Promise<void> {
    await this.unload(id);
    const extConf = Config.Extensions.extensions[id] as ServerExtensionsEntryConfig | undefined;
    if (!extConf) {
      Logger.silly(LOG_TAG, `Skipping ${id} initiation. Extension config is missing.`);
      return;
    }
    if (extConf.enabled === false) {
      Logger.silly(LOG_TAG, `Skipping ${id} initiation. Extension is disabled.`);
      return;
    }

    const extPath = path.join(ProjectPath.ExtensionFolder, id);
    const serverExtPath = path.join(extPath, 'server.js');
    const packageJsonPath = path.join(extPath, 'package.json');

    if (!fs.existsSync(serverExtPath)) {
      Logger.silly(LOG_TAG, `Skipping ${id} server initiation. server.js does not exists`);
      return;
    }
    ExtensionInstaller.checkId(id);

    if (!ExtensionManager.supportsAppVersion(id, extPath, extConf)) {
      return;
    }

    // require() caches the modules, so a reload would run the old code
    ExtensionManager.clearRequireCache(extPath);

    let name = id;
    if (fs.existsSync(packageJsonPath)) {
      if (fs.existsSync(path.join(extPath, 'node_modules'))) {
        Logger.debug(LOG_TAG, `node_modules folder exists. Skipping "npm install".`);
      } else {
        Logger.silly(LOG_TAG, `Running: "npm install --prefer-offline --no-audit --progress=false --omit=dev" in ${extPath}`);
        await exec('npm install  --no-audit --progress=false --omit=dev', {
          cwd: extPath
        });
      }
      const pkg = require(packageJsonPath) as { name?: string };
      if (pkg.name) {
        name = pkg.name;
      }
    }

    const ext = require(serverExtPath) as Partial<IServerExtension<unknown>> | undefined;
    if (typeof ext?.init === 'function') {
      Logger.debug(LOG_TAG, 'Running init on extension: ' + id);
      const extObj = this.createExtensionObject(id, name, ext);
      try {
        await ext.init(extObj);
      } catch (err) {
        // undo what it registered so far; its cleanUp may stop what it started itself
        await this.unload(id);
        throw new Error(`Extension "${id}" failed to start: ${String(err)}`, {cause: err});
      }
    }
  }

  /**
   * Whether the extension may load on this app version (logs why if it may not).
   * Checked on every load and never saved, so an update of the app or the extension checks it again.
   */
  private static supportsAppVersion(id: string, extPath: string, extConf: ServerExtensionsEntryConfig): boolean {
    const appVersion = Config.Environment.appVersion;
    const check = ExtensionAppVersion.check(extPath, appVersion);
    if (check.range === null) {
      Logger.info(LOG_TAG, `Extension "${id}" doesn't declare the app versions it supports ` +
        '("engines": {"pigallery2": "<range>"} in its package.json). Loading it anyway.');
      return true;
    }
    if (check.matches) {
      return true;
    }
    const reason = check.valid
      ? `it supports app versions "${check.range}", this is ${appVersion}`
      : `its app version range "${check.range}" is not a valid semver range`;
    if (extConf.ignoreAppVersion) {
      Logger.warn(LOG_TAG, `Loading extension "${id}" although ${reason} ("ignoreAppVersion" is on).`);
      return true;
    }
    Logger.warn(LOG_TAG, `Not loading extension "${id}": ${reason}. Turn on its "ignoreAppVersion" setting to load it anyway.`);
    return false;
  }

  private async loadAll(): Promise<void> {
    for (const id of Config.Extensions.extensions.keys()) {
      try {
        await this.load(id);
      } catch (err) {
        // one broken extension must not stop the app or the other extensions
        Logger.error(LOG_TAG, `Skipping extension "${id}":`, err);
      }
    }

    if (Config.Extensions.cleanUpUnusedTables) {
      // Clean up tables after all Extension was initialized.
      await SQLConnection.removeUnusedTables();
    }
  }

  /**
   * Runs the extension's cleanUp, then undoes what it registered (its routes and UI go away with its object).
   * Nothing to do if it doesn't run.
   */
  private async unload(id: string): Promise<void> {
    const extension = this.loaded.get(id);
    if (!extension) {
      return;
    }
    const {object, module} = extension;
    Logger.debug(LOG_TAG, 'Cleaning up extension: ' + id);
    // the module that ran init, even if server.js changed since; a failing cleanUp is logged, not thrown
    await object.resources.cleanUp(typeof module.cleanUp === 'function' ? () => module.cleanUp!(object) : undefined);
    this.loaded.delete(id);
  }

  private async unloadAll(): Promise<void> {
    for (const id of [...this.loaded.keys()]) {
      await this.unload(id);
    }
  }
}
