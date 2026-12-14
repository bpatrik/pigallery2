import * as fs from 'node:fs';
import * as path from 'node:path';
import {GenericConfigType, IConfigClass} from 'typeconfig/common';
import {ConfigClassBuilder} from 'typeconfig/node';
import {Config} from '../../../../common/config/private/Config';
import {PrivateConfigClass} from '../../../../common/config/private/PrivateConfigClass';
import {ServerExtensionsEntryConfig} from '../../../../common/config/private/subconfigs/ServerExtensionsConfig';
import {ExtensionInstaller} from '../install/ExtensionInstaller';
import {ExtensionConfigTemplateLoader, ExtensionTemplate} from './ExtensionConfigTemplateLoader';
import {ExtensionConfigWrapper} from './ExtensionConfigWrapper';

/** The entry of an extension in the config, as toJSON() returns it. */
interface EntryValues {
  enabled?: boolean;
  ignoreAppVersion?: boolean;
  linkedPages?: string[];
  configs?: Record<string, unknown>;
}

/**
 * Reads the config.js of an extension again (on reload ↻ and on install), so its new, removed or changed settings
 * apply without a restart.
 */
export class ExtensionConfigReloader {

  /**
   * Rebuilds the extension's entry in the running config and in config.json with its current config.js,
   * also for an extension that was copied into the folder after the app started.
   * Its saved settings are kept if all of them still fit, otherwise it gets its defaults (logged), like at the start of the app;
   * `enabled`, `ignoreAppVersion` and `linkedPages` are kept.
   * config.json is only written if the entry changed.
   * Changes nothing and throws if config.js throws, or if the entry changed but config.json can't be read fully.
   * @param id - the extension id (its folder name), checked by the caller
   */
  public static async reload(id: string): Promise<void> {
    const extPath = ExtensionInstaller.extensionPath(id);
    if (!fs.existsSync(path.join(extPath, 'server.js'))) {
      throw new Error(`Extension ${id} not found: its folder has no server.js`);
    }
    const loader = ExtensionConfigTemplateLoader.Instance;
    ExtensionConfigTemplateLoader.clearRequireCache(extPath);
    const template = loader.loadTemplate(id);

    const running = ExtensionConfigReloader.values(Config, id);
    // the running entry with the new config.js, on a throwaway config
    const preview = ConfigClassBuilder.attachPrivateInterface(new PrivateConfigClass());
    ExtensionConfigReloader.setEntry(preview, id, template, running);
    const changed = !running || JSON.stringify(ExtensionConfigReloader.values(preview, id)) !== JSON.stringify(running);

    const oldTemplate = loader.getTemplate(id);
    loader.setTemplate(template);
    if (!changed) {
      return;
    }
    try {
      // reads the saved settings with the new config.js
      const saved = await ExtensionConfigWrapper.original(false, true);
      await saved.save();
      ExtensionConfigReloader.setEntry(Config, id, template, ExtensionConfigReloader.values(saved, id));
    } catch (e) {
      if (oldTemplate) {
        loader.setTemplate(oldTemplate);
      }
      throw e;
    }
  }

  private static values(config: PrivateConfigClass, id: string): EntryValues | undefined {
    const entry = config.Extensions.extensions[id] as unknown as IConfigClass | undefined;
    return entry ? JSON.parse(JSON.stringify(entry.toJSON({}))) as EntryValues : undefined;
  }

  /**
   * Replaces the entry of the extension with a new one of the template, with the given values.
   */
  private static setEntry(config: PrivateConfigClass, id: string, template: ExtensionTemplate, values: EntryValues | undefined): void {
    if (id === '__proto__' || id === 'constructor' || id === 'prototype') {
      throw new Error(`Invalid extension id: ${id}`);
    }
    const extensions = config.Extensions.extensions;
    if (extensions[id]) {
      extensions.removeProperty(id);
    }
    const fresh = new ServerExtensionsEntryConfig(id);
    if (template.template) {
      // the template class comes from the extension (setConfigTemplate)
      fresh.configs = new template.template() as GenericConfigType;
    }
    extensions.addProperty(id, {type: ServerExtensionsEntryConfig}, fresh);
    const entry = extensions[id] as ServerExtensionsEntryConfig;
    ExtensionConfigTemplateLoader.setAppVersion(entry, id, config);
    if (!values) {
      return;
    }
    if (typeof values.enabled === 'boolean') {
      entry.enabled = values.enabled;
    }
    if (typeof values.ignoreAppVersion === 'boolean') {
      entry.ignoreAppVersion = values.ignoreAppVersion;
    }
    entry.linkedPages = values.linkedPages ?? [];
    if (entry.configs && values.configs && ExtensionConfigWrapper.setSettings(entry, values.configs)) {
      ExtensionConfigReloader.setEntry(config, id, template, {...values, configs: undefined});
    }
  }
}
