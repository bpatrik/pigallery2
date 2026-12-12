import * as fs from 'node:fs';
import * as path from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import type {ReadableStream as NodeReadableStream} from 'node:stream/web';
import AdmZip from 'adm-zip';
import {ProjectPath} from '../../../ProjectPath';
import {Utils} from '../../../../common/Utils';
import {Config} from '../../../../common/config/private/Config';
import {Logger} from '../../../Logger';
import {ExtensionRepository} from './ExtensionRepository';
import {ExtensionListItem} from '../../../../common/entities/extension/ExtensionListItem';
import {ExtensionConfigWrapper} from '../config/ExtensionConfigWrapper';
import {ExtensionPageLinks} from '../config/ExtensionPageLinks';

const LOG_TAG = '[ExtensionInstaller]';

/**
 * The files of the extensions: the list of the repository, downloading and unpacking an extension, and removing it.
 * It knows nothing about loading: ExtensionManager unloads and loads around these steps.
 */
export class ExtensionInstaller {
  public readonly repository = new ExtensionRepository();

  /**
   * Throws for an id that can't be the folder of an extension: one that would reach outside the extension folder.
   * @param id - the extension id, which is its folder name (and its config key)
   */
  public static checkId(id: string): void {
    if (!Utils.isPlainPathSegment(id)) {
      throw new Error(`Invalid extension id: ${id}`);
    }
  }

  /**
   * The extensions of the repository, and whether each is installed.
   */
  public async getExtensionList(): Promise<ExtensionListItem[]> {
    const installed = Array.from(Config.Extensions.extensions.keys()).map(k => k.toLowerCase());
    return (await this.repository.getExtensionList()).map(extension => ({
      ...extension,
      installed: installed.includes(extension.id.toLowerCase())
    }));
  }

  /**
   * Downloads the zip of an extension of the repository into the extension folder.
   * @param repositoryId - the id of the extension in the repository
   * @returns the id of the extension (its folder name, from the repository, not from the request) and the zip
   */
  public async download(repositoryId: string): Promise<{ id: string, zipPath: string }> {
    const extension = (await this.repository.getExtensionList())
      .find(ext => ext.id.toLowerCase() === repositoryId.toLowerCase());
    if (!extension) {
      throw new Error(`Extension with ID ${repositoryId} not found`);
    }
    if (!extension.zipUrl) {
      throw new Error(`Extension ${repositoryId} does not have a zip URL`);
    }
    const id = extension.id;
    ExtensionInstaller.checkId(id);

    const zipPath = path.join(ProjectPath.ExtensionFolder, `${id}.zip`);
    Logger.silly(LOG_TAG, `Downloading extension from ${extension.zipUrl} to ${zipPath}`);
    try {
      await this.downloadFile(extension.zipUrl, zipPath);
    } catch (e) {
      fs.rmSync(zipPath, {force: true});
      throw e;
    }
    return {id, zipPath};
  }

  /**
   * Unpacks the zip into the folder of the extension, over the files that are there: an update overwrites them
   * and keeps what the extension added (e.g. its node_modules). The zip is deleted, also if unpacking fails.
   * A zip with one folder around the files (e.g. a GitHub zip) is unpacked without that folder.
   */
  public unpack(zipPath: string, id: string): void {
    const target = path.join(ProjectPath.ExtensionFolder, id);
    const temp = path.join(target, '__temp_unzip');
    try {
      fs.mkdirSync(target, {recursive: true});
      new AdmZip(zipPath).extractAllTo(temp, true);
      const entries = fs.readdirSync(temp);
      const root = entries.length === 1 && fs.statSync(path.join(temp, entries[0])).isDirectory()
        ? path.join(temp, entries[0]) : temp;
      for (const entry of fs.readdirSync(root)) {
        fs.cpSync(path.join(root, entry), path.join(target, entry), {recursive: true, force: true});
      }
      Logger.silly(LOG_TAG, `Unpacked extension ${id} to ${target}`);
    } catch (error) {
      Logger.error(LOG_TAG, `Error unzipping file: ${String(error)}`);
      throw new Error(`Failed to unzip file: ${String(error)}`, {cause: error});
    } finally {
      fs.rmSync(temp, {recursive: true, force: true});
      fs.rmSync(zipPath, {force: true});
    }
  }

  /**
   * Removes the folder of the extension, its entry of the config and the navbar tabs of its pages.
   * @param id - comes from the request: it only reaches the file path if it is a folder of the extension folder
   */
  public async remove(id: string): Promise<void> {
    if (!Utils.isPlainPathSegment(id)) {
      throw new Error(`Invalid extension id: ${id}`);
    }
    const folder = fs.existsSync(ProjectPath.ExtensionFolder)
      ? fs.readdirSync(ProjectPath.ExtensionFolder).find(f => f === id)
      : undefined;
    if (folder) {
      const extPath = path.join(ProjectPath.ExtensionFolder, folder);
      Logger.silly(LOG_TAG, `Removing extension folder: ${extPath}`);
      fs.rmSync(extPath, {recursive: true, force: true});
    }

    const original = await ExtensionConfigWrapper.original(false, true);
    original.Extensions.extensions.removeProperty(id);
    ExtensionPageLinks.remove(original, id);
    await original.save();
    Config.Extensions.extensions.removeProperty(id);
    ExtensionPageLinks.remove(Config, id);
  }

  private async downloadFile(url: string, outputPath: string): Promise<void> {
    const response = await fetch(url);
    if (!response.ok || !response.body) {
      throw new Error(`Unexpected response ${response.statusText}`);
    }
    // the DOM and the node:stream/web ReadableStream types differ
    await pipeline(Readable.fromWeb(response.body as NodeReadableStream), fs.createWriteStream(outputPath));
  }
}
