import {ConfigClassOptions, IConfigClass, IConfigClassPrivate} from 'typeconfig/common';
import {PrivateConfigClass} from '../../../../common/config/private/PrivateConfigClass';
import {ConfigClassBuilder} from 'typeconfig/node';
import {ExtensionConfigTemplateLoader} from './ExtensionConfigTemplateLoader';
import {NotificationManager} from '../../NotifocationManager';
import {ServerConfig} from '../../../../common/config/private/PrivateConfig';
import * as fs from 'node:fs';


const LOG_TAG = '[ExtensionConfigWrapper]';

/**
 * Wraps to the original config and makes sure all extension-related configs are loaded
 */
export class ExtensionConfigWrapper {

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
      await pc.load(); // loading the basic configs, but we do not know the extension config hierarchy yet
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
      pc.loadSync();
    } catch (e) {
      ExtensionConfigWrapper.onLoadError(e, showDetailedError);
    }
    return pc;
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
