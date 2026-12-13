import * as fs from 'node:fs';
import * as path from 'node:path';
import {GenericConfigType, IConfigClass} from 'typeconfig/common';
import {ConfigClassBuilder} from 'typeconfig/node';
import {Config} from '../../../../common/config/private/Config';
import {PrivateConfigClass} from '../../../../common/config/private/PrivateConfigClass';
import {ServerExtensionsEntryConfig} from '../../../../common/config/private/subconfigs/ServerExtensionsConfig';
import {ExtensionInstaller} from '../install/ExtensionInstaller';
import {Logger} from '../../../Logger';
import {ExtensionConfigTemplateLoader, ExtensionTemplate} from './ExtensionConfigTemplateLoader';
import {ExtensionConfigWrapper} from './ExtensionConfigWrapper';

const LOG_TAG = '[ExtensionConfigReloader]';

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
   * The saved values that still fit are kept, one that doesn't gets its default (logged); `enabled`, `ignoreAppVersion` and `linkedPages` are kept.
   * config.json is only written if the entry changed.
   * Changes nothing and throws if config.js throws, or if the entry changed but config.json can't be read fully.
   * @param id - the extension id (its folder name), checked by the caller
   */
  public static async reload(id: string): Promise<void> {
    const extPath = ExtensionInstaller.extensionPath(id);
    if (!fs.existsSync(path.join(extPath, 'server.js'))) {
      throw new Error(`Extension ${id} not found: its folder has no server.js`);
    }
    // read config.json while the old config.js is still in use: with the new one, a value whose type changed would fail the read
    let saved: (PrivateConfigClass & IConfigClass) | null = null;
    let readError: unknown = null;
    try {
      saved = await ExtensionConfigWrapper.original(false, true);
    } catch (e) {
      readError = e;
    }

    ExtensionConfigTemplateLoader.clearRequireCache(extPath);
    const template = ExtensionConfigTemplateLoader.Instance.loadTemplate(id);

    const running = ExtensionConfigReloader.values(Config, id);
    // the running entry with the new config.js, on a throwaway config: nothing changes before it is clear that it can be saved
    const preview = ConfigClassBuilder.attachPrivateInterface(new PrivateConfigClass());
    ExtensionConfigReloader.setEntry(preview, id, template, running, false);
    if (running && JSON.stringify(ExtensionConfigReloader.values(preview, id)) === JSON.stringify(running)) {
      ExtensionConfigTemplateLoader.Instance.setTemplate(template);
      return;
    }
    if (!saved) {
      // the message says that config.json has to be fixed by hand
      throw readError instanceof Error ? readError : new Error(String(readError));
    }
    ExtensionConfigReloader.setEntry(saved, id, template, ExtensionConfigReloader.values(saved, id), true);
    await saved.save();
    ExtensionConfigReloader.setEntry(Config, id, template, running, false);
    ExtensionConfigTemplateLoader.Instance.setTemplate(template);
  }

  private static values(config: PrivateConfigClass, id: string): EntryValues | undefined {
    const entry = config.Extensions.extensions[id] as unknown as IConfigClass | undefined;
    return entry ? JSON.parse(JSON.stringify(entry.toJSON({}))) as EntryValues : undefined;
  }

  /**
   * Replaces the entry of the extension with a new one of the template, then sets the values one by one.
   * typeconfig only checks a value once the entry is part of the config, so the entry is added first.
   * @param log - log the values that don't fit (only for one of the configs, so each shows once)
   */
  private static setEntry(config: PrivateConfigClass, id: string, template: ExtensionTemplate, values: EntryValues | undefined, log: boolean): void {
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
    if (entry.configs && values.configs) {
      ExtensionConfigReloader.setValues(entry.configs, values.configs, id, '', log);
    }
  }

  // sets the settings that the target still has, also inside its sub-configs; a value that doesn't fit keeps the default
  private static setValues(target: object, values: Record<string, unknown>, id: string, prefix: string, log: boolean): void {
    const settings = target as Record<string, unknown> & { __state?: Record<string, unknown> };
    for (const key of Object.keys(settings.__state ?? {})) {
      if (!(key in values)) {
        continue;
      }
      const current = settings[key];
      const value = values[key];
      if (ExtensionConfigReloader.isObject(current) && '__state' in current && ExtensionConfigReloader.isObject(value)) {
        ExtensionConfigReloader.setValues(current, value, id, prefix + key + '.', log);
        continue;
      }
      try {
        settings[key] = value;
      } catch (e) {
        if (log) {
          Logger.warn(LOG_TAG, `The saved value of setting "${prefix}${key}" of extension "${id}" doesn't fit its config.js any more, using its default: ${String(e)}`);
        }
      }
    }
  }

  private static isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
