import {ConfigClassOptions, GenericConfigType, IConfigClass, IConfigClassPrivate} from 'typeconfig/common';
import {PrivateConfigClass} from '../../../../common/config/private/PrivateConfigClass';
import {ConfigClassBuilder} from 'typeconfig/node';
import {ExtensionConfigTemplateLoader} from './ExtensionConfigTemplateLoader';
import {NotificationManager} from '../../NotifocationManager';
import {ServerConfig} from '../../../../common/config/private/PrivateConfig';
import {ServerExtensionsEntryConfig} from '../../../../common/config/private/subconfigs/ServerExtensionsConfig';
import * as fs from 'node:fs';

// no Logger: it imports the Config, which loads this class
const LOG_TAG = '[ExtensionConfigWrapper]';

/**
 * Wraps to the original config and makes sure all extension-related configs are loaded
 */
export class ExtensionConfigWrapper {

  // the last logged misfit of each extension: the config is read often, each shows once
  private static readonly loggedMisfits = new Map<string, string>();

  /**
   * The saved config, with the env and CLI settings on top.
   * @param throwOnError - throw if the file can't be fully read. Otherwise the rest of it is at its defaults, so saving it would lose settings.
   */
  static async original(showDetailedError = false, throwOnError = false): Promise<PrivateConfigClass & IConfigClass> {
    const pc = ExtensionConfigWrapper.create();
    const configPath = (pc.__options as ConfigClassOptions<ServerConfig>).configPath ?? '';
    try {
      // make sure the config file exists by the time we load it.
      // TODO: remove this once typeconfig is fixed and can properly load defaults in arrays
      if (!ExtensionConfigWrapper.fileExists(pc)) {
        await pc.load();
      }
      if (throwOnError) {
        // load() logs a file that is not a JSON and goes on with the defaults
        JSON.parse(await fs.promises.readFile(configPath, 'utf8'));
      }
      const misfits = ExtensionConfigWrapper.detachMisfits(pc);
      try {
        await pc.load(); // loading the basic configs, but we do not know the extension config hierarchy yet
      } finally {
        ExtensionConfigWrapper.attachDefaults(misfits);
      }
      // TODO make sure that all extensions are present even after loading them from file
    } catch (e) {
      if (throwOnError) {
        throw new Error(`Can't read the config file ${configPath}: ${String(e)}. ` +
          'Nothing was saved, so none of its settings is lost. Fix the file by hand, then restart the app.', {cause: e});
      }
      ExtensionConfigWrapper.onLoadError(e, showDetailedError);
    }
    return pc;
  }

  static originalSync(showDetailedError = false): PrivateConfigClass & IConfigClass {
    const pc = ExtensionConfigWrapper.create();
    try {
      // see original()
      if (!ExtensionConfigWrapper.fileExists(pc)) {
        pc.loadSync();
      }
      const misfits = ExtensionConfigWrapper.detachMisfits(pc);
      try {
        pc.loadSync();
      } finally {
        ExtensionConfigWrapper.attachDefaults(misfits);
      }
    } catch (e) {
      ExtensionConfigWrapper.onLoadError(e, showDetailedError);
    }
    return pc;
  }

  /**
   * Sets the saved settings of an extension. If one of them doesn't fit, the entry is half set and useless.
   * @param entry - part of a config, otherwise typeconfig doesn't check the values
   * @returns the error if they don't fit
   */
  public static setSettings(entry: ServerExtensionsEntryConfig, settings: object): Error | null {
    try {
      (entry.configs as unknown as IConfigClassPrivate<unknown>).__loadJSONObject(settings);
      return null;
    } catch (e) {
      return e instanceof Error ? e : new Error(String(e));
    }
  }

  /**
   * One value of the file that doesn't fit stops the load, so everything after it would be lost. The settings of an
   * extension may not fit its new config.js: they are tried on a throwaway config, and the load skips them if they don't.
   * They are all or nothing, because a setting can depend on another one.
   * @returns the entries whose settings the load skips, with their defaults for attachDefaults()
   */
  private static detachMisfits(pc: PrivateConfigClass & IConfigClassPrivate<unknown>): { entry: ServerExtensionsEntryConfig, defaults: GenericConfigType }[] {
    let saved: Record<string, { configs?: unknown } | null> | undefined;
    try {
      const file = fs.readFileSync((pc.__options as ConfigClassOptions<ServerConfig>).configPath ?? '', 'utf8');
      saved = (JSON.parse(file) as { Extensions?: { extensions?: typeof saved } } | null)?.Extensions?.extensions;
    } catch {
      return []; // no file, or not a JSON: the load handles it
    }
    const misfits: { entry: ServerExtensionsEntryConfig, defaults: GenericConfigType }[] = [];
    let trial: PrivateConfigClass | null = null;
    for (const id of pc.Extensions.extensions.keys()) {
      const entry = pc.Extensions.extensions[id] as ServerExtensionsEntryConfig;
      const settings = saved?.[id]?.configs;
      if (!entry.configs || typeof settings !== 'object' || settings === null) {
        continue;
      }
      trial ??= ExtensionConfigWrapper.create();
      const error = ExtensionConfigWrapper.setSettings(trial.Extensions.extensions[id] as ServerExtensionsEntryConfig, settings);
      if (!error) {
        ExtensionConfigWrapper.loggedMisfits.delete(id);
        continue;
      }
      // its bad values would fail the checks of the next extensions too
      trial.Extensions.extensions.removeProperty(id);
      if (ExtensionConfigWrapper.loggedMisfits.get(id) !== error.message) {
        ExtensionConfigWrapper.loggedMisfits.set(id, error.message);
        console.warn(LOG_TAG, `The saved settings of extension "${id}" don't fit its config.js any more, using its defaults: ${error.message}`);
      }
      misfits.push({entry, defaults: entry.configs});
      entry.configs = undefined as unknown as GenericConfigType;
    }
    return misfits;
  }

  private static attachDefaults(misfits: { entry: ServerExtensionsEntryConfig, defaults: GenericConfigType }[]): void {
    for (const {entry, defaults} of misfits) {
      entry.configs = defaults;
    }
  }

  /**
   * A new config with the templates of the installed extensions, not loaded yet.
   */
  private static create(): PrivateConfigClass & IConfigClassPrivate<unknown> {
    const pc = ConfigClassBuilder.attachPrivateInterface(new PrivateConfigClass());
    ExtensionConfigTemplateLoader.Instance.loadExtensionTemplates(pc);
    return pc;
  }

  private static fileExists(pc: IConfigClassPrivate<unknown>): boolean {
    return fs.existsSync((pc.__options as ConfigClassOptions<ServerConfig>).configPath ?? '');
  }

  private static onLoadError(e: unknown, showDetailedError: boolean): void {
    console.error(LOG_TAG, 'Error during loading config. Reverting to defaults.');
    console.error(e);
    if (showDetailedError) {
      const reason = 'This is most likely due to: 1) you added a bad configuration in the server.json OR 2) The configuration changed in the latest release.';
      console.error(LOG_TAG, reason);
      NotificationManager.error('Can\'t load config. Reverting to default. ' + reason, String(e));
    }
  }
}
