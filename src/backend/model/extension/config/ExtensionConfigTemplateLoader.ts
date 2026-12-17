import {PrivateConfigClass} from '../../../../common/config/private/PrivateConfigClass';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {ServerExtensionsEntryConfig} from '../../../../common/config/private/subconfigs/ServerExtensionsConfig';
import {ProjectPath} from '../../../ProjectPath';
import {Utils} from '../../../../common/Utils';
import {GenericConfigType} from 'typeconfig/common';
import {IServerExtensionConfig} from '../IExtension';
import {ExtensionAppVersion} from '../install/ExtensionAppVersion';

// no Logger: it imports the Config, which loads this class
const LOG_TAG = '[ExtensionConfigTemplateLoader]';


/** The settings class that an extension's config.js sets (none without a config.js). */
export interface ExtensionTemplate {
  folder: string;
  template?: new() => unknown;
}

/**
 * This class decouples the extension management and the config.
 * It helps to solve the "chicken and the egg" which should load first:
 *  Config or the extension as they have a circular dependency
 */
export class ExtensionConfigTemplateLoader {

  private static instance: ExtensionConfigTemplateLoader;

  private extensionList: string[] = [];
  private extensionTemplates: ExtensionTemplate[] = [];

  public static get Instance() {
    if (!this.instance) {
      this.instance = new ExtensionConfigTemplateLoader();
    }

    return this.instance;
  }

  /**
   * Drops the modules of the extension folder (incl. its config.js and node_modules) from the require cache,
   * so the next require reads the files again. Native addons stay: Node can't load them twice.
   */
  public static clearRequireCache(extPath: string): void {
    const prefix = path.resolve(extPath) + path.sep;
    for (const key of Object.keys(require.cache)) {
      if (key.startsWith(prefix) && !key.endsWith('.node')) {
        delete require.cache[key];
      }
    }
  }

  /**
   * Reads the config.js of the extension (through the require cache, see clearRequireCache()).
   * Nothing uses it until setTemplate(). Throws if config.js throws.
   * @param extFolder - the folder name of the extension; its server.js must exist
   */
  public loadTemplate(extFolder: string): ExtensionTemplate {
    return this.loadSingleExtensionTemplate(extFolder, true) ?? {folder: extFolder};
  }

  public getTemplate(extFolder: string): ExtensionTemplate | undefined {
    return this.extensionTemplates.find(et => et.folder === extFolder);
  }

  /**
   * The configs created from now on get this template for the extension, e.g. after a reload (↻).
   */
  public setTemplate(template: ExtensionTemplate): void {
    const i = this.extensionTemplates.findIndex(et => et.folder === template.folder);
    if (i >= 0) {
      this.extensionTemplates[i] = template;
    } else {
      this.extensionTemplates.push(template);
    }
  }

  public loadExtensionTemplates(config: PrivateConfigClass) {
    if (!ProjectPath.ExtensionFolder) {
      throw new Error('Unknown extensions folder.');
    }

    if (!fs.existsSync(ProjectPath.ExtensionFolder)) {
      return;
    }


    const newList = this.getExtensionFolders();
    const loaded = Utils.equalsFilter(this.extensionList, newList);
    this.extensionList = newList;
    // already loaded
    if (!loaded) {
      this.extensionTemplates = [];

      for (let i = 0; i < this.extensionList.length; ++i) {
        const extFolder = this.extensionList[i];
        const template = this.loadSingleExtensionTemplate(extFolder);
        if (template) {
          this.extensionTemplates.push(template);
        }
      }
    }

    this.setTemplatesToConfig(config);
  }

  /**
   * Loads a single extension template
   * @param extFolder The folder name of the extension
   * @param throwOnError - throw if config.js throws; otherwise it is logged and the extension gets no settings
   * @returns The extension template object if the extension is valid, null otherwise
   */
  private loadSingleExtensionTemplate(extFolder: string, throwOnError = false): ExtensionTemplate | null {
    if (!ProjectPath.ExtensionFolder) {
      throw new Error('Unknown extensions folder.');
    }

    const extPath = path.join(ProjectPath.ExtensionFolder, extFolder);
    const configExtPath = path.join(extPath, 'config.js');
    const serverExtPath = path.join(extPath, 'server.js');

    // if server.js is missing, it's not a valid extension
    if (!fs.existsSync(serverExtPath)) {
      return null;
    }

    let template: ExtensionTemplate = {folder: extFolder};

    if (fs.existsSync(configExtPath)) {
      // an extension (e.g. one for another app version) must not break loading the config of the app
      try {
        const extCfg = require(configExtPath) as Partial<IServerExtensionConfig<unknown>> | undefined;
        if (typeof extCfg?.initConfig === 'function') {
          extCfg?.initConfig({
            setConfigTemplate: (templateClass: new() => unknown): void => {
              template = {folder: extFolder, template: templateClass};
            }
          });
        }
      } catch (e) {
        if (throwOnError) {
          throw new Error(`The config.js of extension "${extFolder}" fails: ${String(e)}`, {cause: e});
        }
        console.error(LOG_TAG, `Can't load the config template of extension "${extFolder}", using none:`, e);
        template = {folder: extFolder};
      }
    }

    return template;
  }

  private getExtensionFolders() {
    const list = (fs
      .readdirSync(ProjectPath.ExtensionFolder))
      .filter((f): boolean =>
        fs.statSync(path.join(ProjectPath.ExtensionFolder, f)).isDirectory()
      );
    list.sort();
    return list;
  }

  private setTemplatesToConfig(config: PrivateConfigClass) {
    if (!this.extensionTemplates) {
      return;
    }

    const ePaths = this.extensionTemplates.map(et => et.folder);

    // delete not existing extensions
    for (const prop of config.Extensions.extensions.keys()) {
      if (ePaths.indexOf(prop) > -1) {
        continue;
      }
      config.Extensions.extensions.removeProperty(prop);
    }


    for (let i = 0; i < this.extensionTemplates.length; ++i) {
      const ext = this.extensionTemplates[i];

      let c = config.Extensions.extensions[ext.folder] as ServerExtensionsEntryConfig | undefined;

      // set the new structure with the new def values
      if (!c) {
        c = new ServerExtensionsEntryConfig(ext.folder);
        if (ext.template) {
          // the template class comes from the extension (setConfigTemplate)
          c.configs = new ext.template() as GenericConfigType;
        }
        config.Extensions.extensions.addProperty(ext.folder, {type: ServerExtensionsEntryConfig}, c);
      }
      ExtensionConfigTemplateLoader.setAppVersion(c, ext.folder, config);

    }
  }

  /**
   * Read on every config load, so an update of the app or the extension shows right away.
   */
  public static setAppVersion(c: ServerExtensionsEntryConfig, extFolder: string, config: PrivateConfigClass): void {
    const check = ExtensionAppVersion.check(path.join(ProjectPath.ExtensionFolder, extFolder), config.Environment.appVersion);
    c.appVersionRange = check.range ?? '';
    c.appVersionMatches = check.matches;
  }
}
