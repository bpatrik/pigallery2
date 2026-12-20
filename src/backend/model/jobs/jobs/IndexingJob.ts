import {ObjectManagers} from '../../ObjectManagers';
import * as path from 'node:path';
import * as fs from 'node:fs';
import {Job} from './Job';
import {DefaultsJobs} from '../../../../common/entities/job/JobDTO';
import {JobProgressStates} from '../../../../common/entities/job/JobProgressDTO';
import {ProjectPath} from '../../../ProjectPath';
import {backendTexts} from '../../../../common/BackendTexts';
import {ParentDirectoryDTO} from '../../../../common/entities/DirectoryDTO';
import {FileDTO} from '../../../../common/entities/FileDTO';
import {DiskManager} from '../../fileaccess/DiskManager';
import {DynamicConfig} from '../../../../common/entities/DynamicConfig';


export class IndexingJob<
  S extends { indexChangesOnly: boolean, folder?: string } = { indexChangesOnly: boolean, folder?: string }
> extends Job<S> {
  public readonly Name = DefaultsJobs[DefaultsJobs.Indexing];
  directoriesToIndex: string[] = [];
  public readonly ConfigTemplate: DynamicConfig[] = [
    {
      id: 'indexChangesOnly',
      type: 'boolean',
      name: backendTexts.indexChangesOnly.name,
      description: backendTexts.indexChangesOnly.description,
      defaultValue: true,
    },
    {
      id: 'folder',
      type: 'string',
      name: backendTexts.indexingFolder.name,
      description: backendTexts.indexingFolder.description,
      defaultValue: '',
    },
  ];

  override get LOG_TAG(): string {
    return '[IndexingJob]';
  }

  public get Supported(): boolean {
    return true;
  }

  protected async init(): Promise<void> {
    this.directoriesToIndex = [];
    const folder = this.config.folder || '';
    if (!ProjectPath.resolveInImageFolder(folder)) {
      this.Progress.log('Skipping. Folder is outside of the image folder: ' + folder);
      this.Progress.Skipped++;
      return;
    }
    this.directoriesToIndex.push(path.join('/', folder));
  }

  protected async step(): Promise<boolean> {
    const directory = this.directoriesToIndex.shift();
    if (directory === undefined) {
      if (ObjectManagers.getInstance().IndexingManager.IsSavingInProgress) {
        await ObjectManagers.getInstance().IndexingManager.SavingReady;
      }
      this.Progress.Left = 0;
      return false;
    }
    this.Progress.Left = this.directoriesToIndex.length;

    let scanned: ParentDirectoryDTO<FileDTO> | null = null;
    let dirChanged = true;

    try {

      const absDirPath = path.join(ProjectPath.ImageFolder, directory);
      if (!fs.existsSync(absDirPath)) {
        this.Progress.log('Skipping. Directory does not exist: ' + directory);
        this.Progress.Skipped++;
      } else { // dir should exist now

        // check if the folder got modified if only changes need to be indexed
        if (this.config.indexChangesOnly) {

          const stat = fs.statSync(absDirPath);
          const lastModified = DiskManager.calcLastModified(stat);
          scanned = await ObjectManagers.getInstance().GalleryManager.selectDirStructure(directory);
          // If not modified and it was scanned before, dir is up-to-date
          if (
            scanned &&
            scanned.lastModified === lastModified &&
            scanned.lastScanned != null
          ) {
            dirChanged = false;
          }
        }


        // reindex
        if (dirChanged || !this.config.indexChangesOnly) {
          this.Progress.log('Indexing: ' + directory);
          this.Progress.Processed++;
          scanned =
            await ObjectManagers.getInstance().IndexingManager.indexDirectory(
              directory
            );
        } else {
          this.Progress.log('Skipping. No change for: ' + directory);
          this.Progress.Skipped++;
        }
      }
    } catch (e) {
      this.Progress.log('Skipping. Indexing failed for: ' + directory);
      this.Progress.Skipped++;
      console.error(e);
    }
    if (this.Progress.State !== JobProgressStates.running) {
      return false;
    }
    if (scanned && scanned.directories) {
      for (const item of scanned.directories) {
        this.directoriesToIndex.push(path.join(item.path, item.name));
      }
    }
    return true;
  }
}
