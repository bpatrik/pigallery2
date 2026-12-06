import {ProjectPath} from '../../ProjectPath';
import {Config} from '../../../common/config/private/Config';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import type {ReadableStream as NodeReadableStream} from 'node:stream/web';
import {IObjectManager} from '../database/IObjectManager';
import {Logger} from '../../Logger';
import {IExtensionEvents, IExtensionObject, IServerExtension} from './IExtension';
import {Server} from '../../server';
import {ExtensionEvent} from './ExtensionEvent';
import * as express from 'express';
import {SQLConnection} from '../database/SQLConnection';
import {ExtensionObject} from './ExtensionObject';
import {ExtensionDecoratorObject} from './ExtensionDecorator';
import * as util from 'node:util';
import AdmZip from 'adm-zip';
import {ServerExtensionsEntryConfig} from '../../../common/config/private/subconfigs/ServerExtensionsConfig';
import {ExtensionRepository} from './ExtensionRepository';
import {ExtensionListItem} from '../../../common/entities/extension/ExtensionListItem';
import {ExtensionConfigTemplateLoader} from './ExtensionConfigTemplateLoader';
import {UIExtensionDTO} from '../../../common/entities/extension/IClientUIConfig';
import {ExtensionConfigWrapper} from './ExtensionConfigWrapper';
import {SessionContext} from '../SessionContext';
import {ExtensionAppVersion} from './ExtensionAppVersion';
import {ExtensionInstallResultDTO} from '../../../common/entities/extension/ExtensionInstallResultDTO';
const exec = util.promisify((require('node:child_process') as typeof import('node:child_process')).exec);
const LOG_TAG = '[ExtensionManager]';

export class ExtensionManager implements IObjectManager {

  public static EXTENSION_API_PATH = Config.Server.apiPath + '/extension';
  public repository: ExtensionRepository = new ExtensionRepository();

  /**
   * The manager that serves the extension REST API.
   * The app mounts the API only once (ObjectManagers creates a new manager on every reset), and this is where it goes.
   */
  private static active: ExtensionManager | null = null;
  private static mountedApps = new WeakSet<express.Express>();

  events!: IExtensionEvents; // set by initEvents(), which the constructor calls
  extObjects: Record<string, ExtensionObject<unknown>> = {};
  private serverModules = new WeakMap<IExtensionObject<unknown>, Partial<IServerExtension<unknown>>>();

  constructor() {
    this.initEvents();
  }


  public async init() {
    this.extObjects = {};
    this.initEvents();
    if (!Config.Extensions.enabled) {
      return;
    }
    ExtensionManager.active = this;
    const app = Server.instance?.app;
    if (app && !ExtensionManager.mountedApps.has(app)) {
      ExtensionManager.mountedApps.add(app);
      app.use(ExtensionManager.EXTENSION_API_PATH, (req, res, next) =>
        ExtensionManager.active ? ExtensionManager.active.handleRequest(req, res, next) : next());
    }
    await this.initExtensions();
  }

  /**
   * Passes the request through the routers of the current extension objects.
   * Every extension has its own router, so the routes of a cleaned up extension are gone with its object.
   */
  public handleRequest(req: express.Request, res: express.Response, next: express.NextFunction): void {
    const routers = Object.values(this.extObjects).flatMap(o => [o.uiRouter, o.router]);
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
  }

  public async getExtensionListWithInstallStatus(): Promise<ExtensionListItem[]> {
    const extensionList = await this.repository.getExtensionList();

    // Add installed status to each extension
    return extensionList.map(extension => {
      // Check if the extension is installed by looking for its name in the installed extensions
      const isInstalled = Array.from(Config.Extensions.extensions.keys()).some(
        key => key.toLowerCase() === extension.id.toLowerCase()
      );

      return {
        ...extension,
        installed: isInstalled
      };
    });
  }

  public async cleanUp() {
    // no check of Extensions.enabled: the extensions may have been switched off since they loaded
    this.initEvents(); // reset events
    await this.cleanUpExtensions();
    if (ExtensionManager.active === this) {
      ExtensionManager.active = null;
    }
    this.extObjects = {};
  }

  /**
   * Install an extension from the repository
   * @param extensionId - The repository extension ID (not to be confused with the unique internal extensionId used in extObjects)
   * @returns appVersionMismatch if the extension doesn't support the app version: it is installed, but not loaded
   */
  public async installExtension(extensionId: string): Promise<ExtensionInstallResultDTO> {
    if (!Config.Extensions.enabled) {
      throw new Error('Extensions are disabled');
    }

    Logger.debug(LOG_TAG, `Installing extension with ID: ${extensionId}`);

    // Get the extension list
    const extensionList = await this.repository.getExtensionList();

    // Find the extension with the given ID
    const extension = extensionList.find(ext => ext.id.toLowerCase() === extensionId.toLowerCase());

    if (!extension) {
      throw new Error(`Extension with ID ${extensionId} not found`);
    }

    if (!extension.zipUrl) {
      throw new Error(`Extension ${extensionId} does not have a zip URL`);
    }

    // the folder name comes from the repository's id, not from the request
    const folder = extension.id;
    if (!ExtensionManager.isFolderName(folder)) {
      throw new Error(`Invalid extension id: ${folder}`);
    }

    // Download the zip file
    const zipFilePath = path.join(ProjectPath.ExtensionFolder, `${folder}.zip`);
    Logger.silly(LOG_TAG, `Downloading extension from ${extension.zipUrl} to ${zipFilePath}`);

    await this.downloadFile(extension.zipUrl, zipFilePath);

    // Create the extension directory
    const extensionDir = path.join(ProjectPath.ExtensionFolder, folder);
    if (!fs.existsSync(extensionDir)) {
      await fs.promises.mkdir(extensionDir, {recursive: true});
    }

    // Unzip the file
    Logger.silly(LOG_TAG, `Unzipping extension to ${extensionDir}`);
    this.unzipFile(zipFilePath, extensionDir);

    // Update the configuration
    Logger.silly(LOG_TAG, `Updating configuration for extension ${folder}`);

    ExtensionConfigTemplateLoader.Instance.loadSingleExtension(folder, Config);

    // Initialize the extension
    Logger.silly(LOG_TAG, `Initializing extension ${folder}`);
    await this.initSingleExtension(folder);

    // Clean up the temporary file
    if (fs.existsSync(zipFilePath)) {
      fs.unlinkSync(zipFilePath);
    }

    Logger.debug(LOG_TAG, `Extension ${extensionId} installed successfully`);

    const result: ExtensionInstallResultDTO = {success: true};
    const check = ExtensionAppVersion.check(extensionDir, Config.Environment.appVersion);
    const extConf = Config.Extensions.extensions[folder] as ServerExtensionsEntryConfig | undefined;
    if (!check.matches && !extConf?.ignoreAppVersion) {
      result.appVersionMismatch = {range: check.range ?? '', appVersion: Config.Environment.appVersion ?? ''};
    }
    return result;
  }

  /**
   * Reload an extension by cleaning up and re-initializing it
   * @param configKey - The key used in Config.Extensions.extensions map (typically the folder name)
   */
  public async reloadExtension(configKey: string): Promise<void> {
    if (!Config.Extensions.enabled) {
      throw new Error('Extensions are disabled');
    }

    Logger.debug(LOG_TAG, `Reloading extension with config key: ${configKey}`);

    // Find the unique extension ID by matching the folder name
    let uniqueExtensionId: string | null = null;
    for (const id of Object.keys(this.extObjects)) {
      if (this.extObjects[id].folder === configKey) {
        uniqueExtensionId = id;
        break;
      }
    }

    if (!Array.from(Config.Extensions.extensions.keys()).includes(configKey)) {
      throw new Error(`Extension with config key ${configKey} not found in configuration`);
    }

    // An extension without an object (no init function, or it was not loaded yet) has nothing to clean up
    if (uniqueExtensionId) {
      await this.cleanUpSingleExtension(uniqueExtensionId);
    }

    await this.initSingleExtension(configKey);

    Logger.debug(LOG_TAG, `Extension ${configKey} reloaded successfully`);
  }

  /**
   * The settings that decide whether an extension loads, per config key. See applyLoadSettings().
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
   * Delete an extension by cleaning up, removing its folder, and removing it from configuration
   * @param configKey - The key used in Config.Extensions.extensions map (typically the folder name)
   */
  public async deleteExtension(configKey: string): Promise<void> {
    if (!Config.Extensions.enabled) {
      throw new Error('Extensions are disabled');
    }

    if (!ExtensionManager.isFolderName(configKey)) {
      throw new Error(`Invalid extension config key: ${configKey}`);
    }

    Logger.debug(LOG_TAG, `Deleting extension with config key: ${configKey}`);

    // Find the unique extension ID by matching the folder name
    let uniqueExtensionId: string | null = null;
    for (const id of Object.keys(this.extObjects)) {
      if (this.extObjects[id].folder === configKey) {
        uniqueExtensionId = id;
        break;
      }
    }

    if (!uniqueExtensionId) {
      // The extension does not have an extension object, probably it had no init function
      Logger.silly(LOG_TAG, `Extension with config key ${configKey} not found in configuration`);
    }else{
      // Clean up the extension
      await this.cleanUpSingleExtension(uniqueExtensionId);
    }

    // Remove the extension folder. Only a folder that is listed in the extension folder:
    // configKey comes from the request, it never reaches the file path.
    const folder = fs.existsSync(ProjectPath.ExtensionFolder)
      ? fs.readdirSync(ProjectPath.ExtensionFolder).find(f => f === configKey)
      : undefined;
    if (folder) {
      const extPath = path.join(ProjectPath.ExtensionFolder, folder);
      Logger.silly(LOG_TAG, `Removing extension folder: ${extPath}`);
      fs.rmSync(extPath, {recursive: true, force: true});
    }

    // Remove from configuration
    const original = await ExtensionConfigWrapper.original();
    original.Extensions.extensions.removeProperty(configKey);
    await original.save();
    Config.Extensions.extensions.removeProperty(configKey);

    Logger.debug(LOG_TAG, `Extension ${configKey} deleted successfully`);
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

  /**
   * An extension folder is a single, plain folder name inside the extension folder.
   */
  private static isFolderName(name: string): boolean {
    return typeof name === 'string' && name !== '' && name !== '.' && name !== '..' &&
      !/[/\\\0]/.test(name);
  }

  /**
   * The UI contributions that the user of the session may see (nothing without a session, e.g. on the login page).
   */
  getUIExtensionConfigs(session: SessionContext | undefined): UIExtensionDTO[] {
    const role = session?.user?.role;
    return Object.values(this.extObjects)
      .map(obj => ({extensionId: obj.extensionId, actions: obj.ui.getActionDTOs(role), modules: obj.ui.getModuleDTOs(role)}))
      .filter(dto => dto.actions.length > 0 || dto.modules.length > 0);
  }

  private initEvents() {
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

  private createUniqueExtensionObject(extensionName: string, folderName: string): IExtensionObject<unknown> {
    let uniqueExtensionId = extensionName;
    if (this.extObjects[uniqueExtensionId]) {
      let i = 2;
      while (this.extObjects[`${extensionName}_${i}`]) {
        i++;
      }
      uniqueExtensionId = `${extensionName}_${i}`;
    }
    if (!this.extObjects[uniqueExtensionId]) {
      this.extObjects[uniqueExtensionId] = new ExtensionObject(uniqueExtensionId, extensionName, folderName, this.events);
    }
    return this.extObjects[uniqueExtensionId];
  }

  /**
   * Initialize a single extension
   * @param configKey The key used in Config.Extensions.extensions map (typically the folder name)
   * @returns Promise that resolves when the extension is initialized
   */
  private async initSingleExtension(configKey: string): Promise<void> {
    const extConf: ServerExtensionsEntryConfig = Config.Extensions.extensions[configKey] as ServerExtensionsEntryConfig;
    if (!extConf) {
      Logger.silly(LOG_TAG, `Skipping ${configKey} initiation. Extension config is missing.`);
      return;
    }
    const folderName = extConf.path;
    let extName = folderName;

    if (extConf.enabled === false) {
      Logger.silly(LOG_TAG, `Skipping ${folderName} initiation. Extension is disabled.`);
      return;
    }

    const extPath = path.join(ProjectPath.ExtensionFolder, folderName);
    const serverExtPath = path.join(extPath, 'server.js');
    const packageJsonPath = path.join(extPath, 'package.json');

    if (!fs.existsSync(serverExtPath)) {
      Logger.silly(LOG_TAG, `Skipping ${folderName} server initiation. server.js does not exists`);
      return;
    }

    if (!ExtensionManager.supportsAppVersion(folderName, extPath, extConf)) {
      return;
    }

    // require() caches the modules, so a reload would run the old code
    ExtensionManager.clearRequireCache(extPath);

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
        extName = pkg.name;
      }
    }

    const ext = require(serverExtPath) as Partial<IServerExtension<unknown>> | undefined;
    if (typeof ext?.init === 'function') {
      Logger.debug(LOG_TAG, 'Running init on extension: ' + folderName);
      const extObj = this.createUniqueExtensionObject(extName, folderName);
      this.serverModules.set(extObj, ext);
      try {
        await ext.init(extObj);
      } catch (err) {
        // undo what it registered so far; its cleanUp may stop what it started itself
        await this.cleanUpSingleExtension(extObj.extensionId);
        throw new Error(`Extension "${folderName}" failed to start: ${String(err)}`, {cause: err});
      }
    }
  }

  /**
   * Whether the extension may load on this app version (logs why if it may not).
   * Checked on every load and never saved, so an update of the app or the extension checks it again.
   */
  private static supportsAppVersion(folderName: string, extPath: string, extConf: ServerExtensionsEntryConfig): boolean {
    const appVersion = Config.Environment.appVersion;
    const check = ExtensionAppVersion.check(extPath, appVersion);
    if (check.range === null) {
      Logger.info(LOG_TAG, `Extension "${folderName}" doesn't declare the app versions it supports ` +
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
      Logger.warn(LOG_TAG, `Loading extension "${folderName}" although ${reason} ("ignoreAppVersion" is on).`);
      return true;
    }
    Logger.warn(LOG_TAG, `Not loading extension "${folderName}": ${reason}. Turn on its "ignoreAppVersion" setting to load it anyway.`);
    return false;
  }

  /**
   * Initialize all extensions
   */
  private async initExtensions() {
    for (const prop of Config.Extensions.extensions.keys()) {
      try {
        await this.initSingleExtension(prop);
      } catch (err) {
        // one broken extension must not stop the app or the other extensions
        Logger.error(LOG_TAG, `Skipping extension "${prop}":`, err);
      }
    }

    if (Config.Extensions.cleanUpUnusedTables) {
      // Clean up tables after all Extension was initialized.
      await SQLConnection.removeUnusedTables();
    }
  }

  private async cleanUpSingleExtension(uniqueExtensionId: string): Promise<void> {
    const extObj = this.extObjects[uniqueExtensionId];
    if (!extObj) {
      Logger.silly(LOG_TAG, `Extension ${uniqueExtensionId} not found in extObjects, skipping cleanup`);
      return;
    }

    // the module that ran init, even if server.js changed since
    const ext = this.serverModules.get(extObj);
    Logger.debug(LOG_TAG, 'Cleaning up extension: ' + extObj.extensionName);
    // runs the extension's cleanUp, then undoes what it registered, also if its cleanUp fails (logged, not thrown)
    await extObj.resources.cleanUp(ext && typeof ext.cleanUp === 'function' ? () => ext.cleanUp!(extObj) : undefined);

    // its routes and UI actions go away with the object
    delete this.extObjects[uniqueExtensionId];
  }

  private async cleanUpExtensions() {
    for (const uniqueExtensionId of Object.keys(this.extObjects)) {
      await this.cleanUpSingleExtension(uniqueExtensionId);
    }
  }

  private async downloadFile(url: string, outputPath: string): Promise<void> {
    const response = await fetch(url);

    if (!response.ok || !response.body) {
      throw new Error(`Unexpected response ${response.statusText}`);
    }

    const nodeReadable = Readable.fromWeb(response.body as NodeReadableStream); // the DOM and the node:stream/web ReadableStream types differ

    // Pipe the response body to a file
    await pipeline(nodeReadable, fs.createWriteStream(outputPath));
  }

  private unzipFile(zipFilePath: string, outputPath: string): void {
    try {
      // Extract to temp first
      const tempExtractPath = path.join(outputPath, '__temp_unzip');

      const zip = new AdmZip(zipFilePath);
      zip.extractAllTo(tempExtractPath, true);

      // Flatten directory
      // Check for single subdirectory
      const entries = fs.readdirSync(tempExtractPath);
      if (entries.length === 1) {
        const singleDirPath = path.join(tempExtractPath, entries[0]);
        const stat = fs.statSync(singleDirPath);

        if (stat.isDirectory()) {
          const innerFiles = fs.readdirSync(singleDirPath);

          // Move contents of the inner folder to outputPath
          innerFiles.forEach((file) => {
            const src = path.join(singleDirPath, file);
            const dest = path.join(outputPath, file);
            fs.renameSync(src, dest);
          });

          // Remove the temp and wrapper folder
          fs.rmSync(tempExtractPath, {recursive: true, force: true});

          console.log('Flattened and extracted successfully.');
        } else {
          // It's not a folder, just move it directly
          fs.renameSync(singleDirPath, path.join(outputPath, entries[0]));
          fs.rmSync(tempExtractPath, {recursive: true, force: true});
          console.log('Moved single file directly.');
        }
      } else {
        // Multiple entries, just move all
        entries.forEach((entry) => {
          const src = path.join(tempExtractPath, entry);
          const dest = path.join(outputPath, entry);
          fs.renameSync(src, dest);
        });

        fs.rmSync(tempExtractPath, {recursive: true, force: true});
        console.log('Extracted with multiple top-level items.');
      }
    } catch (error) {
      Logger.error(LOG_TAG, `Error unzipping file: ${String(error)}`);
      throw new Error(`Failed to unzip file: ${String(error)}`, {cause: error});
    }
  }
}
