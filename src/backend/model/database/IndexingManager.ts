import {DirectoryBaseDTO, DirectoryDTOUtils, DirectoryPathDTO, ParentDirectoryDTO} from '../../../common/entities/DirectoryDTO';
import {DirectoryEntity} from './enitites/DirectoryEntity';
import {SQLConnection} from './SQLConnection';
import {PhotoEntity, PhotoMetadataEntity} from './enitites/PhotoEntity';
import {Utils} from '../../../common/Utils';
import {PhotoMetadata,} from '../../../common/entities/PhotoDTO';
import {DataSource, ObjectLiteral, Repository} from 'typeorm';
import {MediaEntity} from './enitites/MediaEntity';
import {MediaDTO, MediaDTOUtils} from '../../../common/entities/MediaDTO';
import {VideoEntity} from './enitites/VideoEntity';
import {FileEntity} from './enitites/FileEntity';
import {FileDTO} from '../../../common/entities/FileDTO';
import {NotificationManager} from '../NotifocationManager';
import {ObjectManagers} from '../ObjectManagers';
import {Logger} from '../../Logger';
import {ServerPG2ConfMap, ServerSidePG2ConfAction,} from '../../../common/PG2ConfMap';
import {ProjectPath} from '../../ProjectPath';
import * as path from 'node:path';
import * as fs from 'node:fs';
import {SearchQueryDTO} from '../../../common/entities/SearchQueryDTO';
import {MDFileEntity} from './enitites/MDFileEntity';
import {MDFileDTO} from '../../../common/entities/MDFileDTO';
import {DiskManager} from '../fileaccess/DiskManager';
import {ExtensionDecorator} from '../extension/events/ExtensionDecorator';

const LOG_TAG = '[IndexingManager]';

export class IndexingManager {
  SavingReady: Promise<void> | null = null;
  private SavingReadyPR: (() => void) | null = null;
  private savingQueue: { dir: ParentDirectoryDTO; promise: Promise<void>; resolve: () => void; reject: (e: unknown) => void }[] = [];
  private isSaving = false;

  get IsSavingInProgress(): boolean {
    return this.SavingReady !== null;
  }

  private static async processServerSidePG2Conf(
    parent: DirectoryPathDTO,
    files: FileDTO[]
  ): Promise<void> {
    for (const f of files) {
      if (ServerPG2ConfMap[f.name] === ServerSidePG2ConfAction.SAVED_SEARCH) {
        const fullMediaPath = path.join(
          ProjectPath.ImageFolder,
          parent.path,
          parent.name,
          f.name
        );

        Logger.silly(
          LOG_TAG,
          'Saving saved-searches to DB from:',
          fullMediaPath
        );
        const savedSearches =
          JSON.parse(await fs.promises.readFile(fullMediaPath, 'utf8')) as { name: string; searchQuery: SearchQueryDTO }[];
        for (const s of savedSearches) {
          try {
            await ObjectManagers.getInstance().AlbumManager.addIfNotExistSavedSearch(
              s.name,
              s.searchQuery,
              true
            );
          } catch (e) {
            // a bad entry should not stop indexing, tell the admins instead
            Logger.warn(LOG_TAG, `Skipping saved search '${s?.name}' of ${fullMediaPath}:`, e);
            NotificationManager.warning(`Could not save album '${s?.name}' of ${fullMediaPath}. Is its search query valid?`, {
              name: s?.name,
              searchQuery: s?.searchQuery,
              error: String(e)
            });
          }
        }
      }
    }
  }

  /**
   * Indexes a dir, but returns early with the scanned version,
   * does not wait for the DB to be saved
   */
  public async indexDirectory(
    relativeDirectoryName: string,
    waitForSave = false
  ): Promise<ParentDirectoryDTO> {
    try {
      // Check if root is still a valid (non-empty) folder
      // With weak devices, it is possible that the media that stores
      // the galley gets unmounted that triggers a full gallery wipe.
      // Prevent it by stopping indexing on an empty folder,
      // unless nothing is indexed yet (e.g.: fresh install with an empty gallery).
      if (fs.readdirSync(ProjectPath.ImageFolder).length === 0 &&
        await this.hasIndexedFiles()) {
        throw new Error('Root directory is empty. This is probably error and would erase gallery database. Stopping indexing.');
      }

      const scannedDirectory = await DiskManager.scanDirectory(
        relativeDirectoryName
      );

      const dirClone = Utils.clone(scannedDirectory);
      // filter server side only config from returning
      dirClone.metaFile = dirClone.metaFile.filter(
        (m) => !ServerPG2ConfMap[m.name]
      );

      DirectoryDTOUtils.addReferences(dirClone);

      if (waitForSave === true) {
        // save directory to DB and wait until saving finishes
        await this.queueForSave(scannedDirectory);
        return dirClone;
      }

      // save directory to DB in the background
      this.queueForSave(scannedDirectory).catch(console.error);
      return dirClone;
    } catch (error) {
      NotificationManager.warning(
        'Unknown indexing error for: ' + relativeDirectoryName,
        String(error)
      );
      console.error(error);
      throw error;
    }
  }

  private async hasIndexedFiles(): Promise<boolean> {
    const connection = await SQLConnection.getConnection();
    for (const entity of [MediaEntity, FileEntity]) {
      if (await connection.getRepository(entity).createQueryBuilder('file').getExists()) {
        return true;
      }
    }
    return false;
  }

  async resetDB(): Promise<void> {
    Logger.info(LOG_TAG, 'Resetting DB');
    const connection = await SQLConnection.getConnection();
    await connection
      .getRepository(DirectoryEntity)
      .createQueryBuilder('directory')
      .delete()
      .execute();
  }

  public async saveToDB(scannedDirectory: ParentDirectoryDTO): Promise<void> {
    this.isSaving = true;
    try {
      const connection = await SQLConnection.getConnection();
      const serverSideConfigs = scannedDirectory.metaFile.filter(
        (m) => !!ServerPG2ConfMap[m.name]
      );
      scannedDirectory.metaFile = scannedDirectory.metaFile.filter(
        (m) => !ServerPG2ConfMap[m.name]
      );
      const currentDirId: number = await this.saveParentDir(
        connection,
        scannedDirectory
      );
      await this.saveChildDirs(connection, currentDirId, scannedDirectory);
      await this.saveMedia(connection, currentDirId, scannedDirectory.media);
      await this.saveMetaFiles(connection, currentDirId, scannedDirectory);
      await IndexingManager.processServerSidePG2Conf(scannedDirectory, serverSideConfigs);
      await ObjectManagers.getInstance().onDataChange(scannedDirectory);
      try {
        await this.directoryIndexed(scannedDirectory);
      } catch (e) {
        // the directory is saved: a failing extension should not stop the indexing
        Logger.error(LOG_TAG, 'An extension failed after indexing ' + path.join(scannedDirectory.path, scannedDirectory.name) + ':', e);
      }
    } finally {
      this.isSaving = false;
    }
  }

  /**
   * Only tells the extensions that the directory is saved.
   * It runs before the saving is over (isSaving), so the next directory of the queue waits for it.
   */
  @ExtensionDecorator(e => e.gallery.IndexingManager.directoryIndexed)
  private async directoryIndexed(_directory: ParentDirectoryDTO): Promise<void> {
    // the extensions do the work
  }

  // Todo fix it, once typeorm support connection pools for sqlite
  /**
   * Queues up a directory to save to the DB.
   * Returns a promise that resolves when the directory is saved.
   */
  protected async queueForSave(
    scannedDirectory: ParentDirectoryDTO
  ): Promise<void> {
    // Is this dir already queued for saving?
    const existingIndex = this.savingQueue.findIndex(
      (entry): boolean =>
        entry.dir.name === scannedDirectory.name &&
        entry.dir.path === scannedDirectory.path &&
        entry.dir.lastModified === scannedDirectory.lastModified &&
        entry.dir.lastScanned === scannedDirectory.lastScanned &&
        // same scan result (the lists are compared by reference, so a new scan of the same directory is queued again)
        entry.dir.media === scannedDirectory.media &&
        entry.dir.metaFile === scannedDirectory.metaFile
    );
    if (existingIndex !== -1) {
      return this.savingQueue[existingIndex].promise;
    }

    // queue for saving
    // assigned synchronously by the Promise executor below
    let resolveFn!: () => void;
    let rejectFn!: (e: unknown) => void;
    const promise = new Promise<void>((resolve, reject): void => {
      resolveFn = resolve;
      rejectFn = reject;
    });

    this.savingQueue.push({dir: scannedDirectory, promise, resolve: resolveFn, reject: rejectFn});

    if (this.savingQueue.length > 100) {
      Logger.warn(LOG_TAG, 'Saving queue is growing large:', this.savingQueue.length);
    }

    this.runSavingLoop().catch(console.error);

    return promise;
  }

  protected async runSavingLoop(): Promise<void> {

    // start saving if not already started
    if (!this.SavingReady) {
      this.SavingReady = new Promise<void>((resolve): void => {
        this.SavingReadyPR = resolve;
      });
    }
    try {
      while (this.isSaving === false && this.savingQueue.length > 0) {
        const item = this.savingQueue[0];
        try {
          await this.saveToDB(item.dir);
          item.resolve();
        } catch (e) {
          // reject current and remaining queued items to avoid hanging promises
          item.reject(e);
          this.savingQueue.shift();
          for (const remaining of this.savingQueue) {
            remaining.reject(e);
          }
          this.savingQueue = [];
          this.checkSavingReady();
          throw e;
        }
        this.savingQueue.shift();
      }
    } finally {
      this.checkSavingReady();
    }
  }

  protected async saveParentDir(
    connection: DataSource,
    scannedDirectory: ParentDirectoryDTO
  ): Promise<number> {
    const directoryRepository = connection.getRepository(DirectoryEntity);

    const currentDir: DirectoryEntity | null = await directoryRepository
      .createQueryBuilder('directory')
      .where('directory.name = :name AND directory.path = :path', {
        name: scannedDirectory.name,
        path: scannedDirectory.path,
      })
      .getOne();
    if (currentDir) {
      // Updated parent dir (if it was in the DB previously)
      currentDir.lastModified = scannedDirectory.lastModified;
      currentDir.lastScanned = scannedDirectory.lastScanned;
      await directoryRepository.save(currentDir);
      return currentDir.id;
    } else {
      return (
        await directoryRepository.insert({
          lastModified: scannedDirectory.lastModified,
          lastScanned: scannedDirectory.lastScanned,
          name: scannedDirectory.name,
          path: scannedDirectory.path,
        })
      ).identifiers[0]['id'] as number;
    }
  }

  protected async saveChildDirs(
    connection: DataSource,
    currentDirId: number,
    scannedDirectory: ParentDirectoryDTO
  ): Promise<void> {
    const directoryRepository = connection.getRepository(DirectoryEntity);

    // update subdirectories that does not have a parent
    await directoryRepository
      .createQueryBuilder()
      .update(DirectoryEntity)
      .set({parent: {id: currentDirId}})
      .where('path = :path', {
        path: DiskManager.pathFromParent(scannedDirectory),
      })
      .andWhere('name NOT LIKE :root', {root: DiskManager.dirName('.')})
      .andWhere('parent IS NULL')
      .execute();

    // save subdirectories
    const childDirectories = await directoryRepository
      .createQueryBuilder('directory')
      .leftJoinAndSelect('directory.parent', 'parent')
      .where('directory.parent = :dir', {
        dir: currentDirId,
      })
      .getMany();

    for (const directory of scannedDirectory.directories) {
      // Was this child Dir already indexed before?
      const dirIndex = childDirectories.findIndex(
        (d): boolean => d.name === directory.name
      );

      if (dirIndex !== -1) {
        // directory found
        childDirectories.splice(dirIndex, 1);
      } else {
        // dir does not exist yet
        directory.parent = {id: currentDirId} as ParentDirectoryDTO;
        (directory as DirectoryEntity).lastScanned = null; // new child dir, not fully scanned yet
        const d = await directoryRepository.insert(
          directory as DirectoryEntity
        );

        await this.saveMedia(
          connection,
          d.identifiers[0]['id'] as number,
          directory.media ?? []
        );
      }
    }

    // Remove child Dirs that are not anymore in the parent dir
    await directoryRepository.remove(childDirectories, {
      chunk: Math.max(Math.ceil(childDirectories.length / 500), 1),
    });
  }

  protected async saveMetaFiles(
    connection: DataSource,
    currentDirID: number,
    scannedDirectory: ParentDirectoryDTO
  ): Promise<void> {
    const fileRepository = connection.getRepository(FileEntity);
    const MDfileRepository = connection.getRepository(MDFileEntity);
    // save files
    const indexedMetaFiles = await fileRepository
      .createQueryBuilder('file')
      .where('file.directory = :dir', {
        dir: currentDirID,
      })
      .getMany();

    const metaFilesToInsert = [];
    const MDFilesToUpdate = [];
    for (const item of scannedDirectory.metaFile) {
      let metaFile: FileDTO | null = null;
      for (let j = 0; j < indexedMetaFiles.length; j++) {
        if (indexedMetaFiles[j].name === item.name) {
          metaFile = indexedMetaFiles[j];
          indexedMetaFiles.splice(j, 1);
          break;
        }
      }
      if (metaFile == null) {
        // not in DB yet; the parent reference is circular, so it is left out of the clone
        const {directory: _directory, ...file} = item;
        metaFile = {...Utils.clone(file), directory: {id: currentDirID} as DirectoryBaseDTO};
        metaFilesToInsert.push(metaFile);
      } else if ((item as MDFileDTO).date) {
        if ((item as MDFileDTO).date != (metaFile as MDFileDTO).date) {
          (metaFile as MDFileDTO).date = (item as MDFileDTO).date;
          MDFilesToUpdate.push(metaFile);
        }
      }
    }

    const MDFiles = metaFilesToInsert.filter(f => !isNaN((f as MDFileDTO).date));
    const generalFiles = metaFilesToInsert.filter(f => isNaN((f as MDFileDTO).date));
    await fileRepository.save(generalFiles, {
      chunk: Math.max(Math.ceil(generalFiles.length / 500), 1),
    });
    await MDfileRepository.save(MDFiles, {
      chunk: Math.max(Math.ceil(MDFiles.length / 500), 1),
    });
    await MDfileRepository.save(MDFilesToUpdate, {
      chunk: Math.max(Math.ceil(MDFilesToUpdate.length / 500), 1),
    });
    await fileRepository.remove(indexedMetaFiles, {
      chunk: Math.max(Math.ceil(indexedMetaFiles.length / 500), 1),
    });
  }

  protected async saveMedia(
    connection: DataSource,
    parentDirId: number,
    media: MediaDTO[]
  ): Promise<void> {
    const mediaRepository = connection.getRepository(MediaEntity);
    const photoRepository = connection.getRepository(PhotoEntity);
    const videoRepository = connection.getRepository(VideoEntity);
    // save media
    let indexedMedia = await mediaRepository
      .createQueryBuilder('media')
      .where('media.directory = :dir', {
        dir: parentDirId,
      })
      .getMany();

    const mediaChange = {
      saveP: [] as MediaDTO[], // save/update photo
      saveV: [] as MediaDTO[], // save/update video
      insertP: [] as MediaDTO[], // insert photo
      insertV: [] as MediaDTO[], // insert video
    };
    const personsPerPhoto: { faces: { name: string, mediaId?: number }[]; mediaName: string }[] = [];
    for (let i = 0; i < media.length; i++) {
      let mediaItem: MediaDTO | null = null;
      for (let j = 0; j < indexedMedia.length; j++) {
        if (indexedMedia[j].name === media[i].name) {
          mediaItem = indexedMedia[j];
          indexedMedia.splice(j, 1);
          break;
        }
      }

      const faces = (media[i].metadata as PhotoMetadata).faces;
      const scannedFaces: { name: string }[] = faces || [];
      if (faces) {
        // if it has faces, cache them
        // make the list distinct (some photos may contain the same person multiple times)
        (media[i].metadata as PhotoMetadataEntity).persons = [
          ...new Set(faces.map((f) => f.name)),
        ];
      } else {
        // the persons are not loaded with the media, so withRemovedAsNull() can't clear them
        (media[i].metadata as PhotoMetadataEntity).persons = null!;
      }
      (media[i].metadata as PhotoMetadataEntity).personsLength = (media[i].metadata as PhotoMetadataEntity)?.persons?.length || 0;


      if (mediaItem == null) {
        // Media not in DB yet; the parent reference is circular, so it is left out of the clone
        const {directory: _directory, ...newMedia} = media[i];
        mediaItem = {...Utils.clone(newMedia), directory: {id: parentDirId} as DirectoryBaseDTO};
        (MediaDTOUtils.isPhoto(mediaItem)
            ? mediaChange.insertP
            : mediaChange.insertV
        ).push(mediaItem);
      } else {
        // Media already in the DB, only needs to be updated
        const metadata = IndexingManager.withRemovedAsNull(mediaItem.metadata, media[i].metadata);
        // persons and personsLength are not loaded with the media; they only change with the faces
        if (!Utils.equalsFilter(mediaItem.metadata, metadata, ['persons', 'personsLength'])) {
          mediaItem.metadata = metadata;
          (MediaDTOUtils.isPhoto(mediaItem)
              ? mediaChange.saveP
              : mediaChange.saveV
          ).push(mediaItem);
        }
      }

      personsPerPhoto.push({
        faces: scannedFaces,
        mediaName: mediaItem.name
      });
    }

    await this.saveChunk(photoRepository, mediaChange.saveP, 100);
    await this.saveChunk(videoRepository, mediaChange.saveV, 100);
    await this.saveChunk(photoRepository, mediaChange.insertP, 100);
    await this.saveChunk(videoRepository, mediaChange.insertV, 100);

    indexedMedia = await mediaRepository
      .createQueryBuilder('media')
      .where('media.directory = :dir', {
        dir: parentDirId,
      })
      .select(['media.name', 'media.id'])
      .getMany();

    const persons: { name: string; mediaId: number }[] = [];
    personsPerPhoto.forEach((group): void => {
      const mIndex = indexedMedia.findIndex(
        (m): boolean => m.name === group.mediaName
      );
      group.faces.forEach((sf) =>
        (sf.mediaId = indexedMedia[mIndex].id)
      );

      persons.push(...group.faces as { name: string; mediaId: number }[]);
      indexedMedia.splice(mIndex, 1);
    });

    await ObjectManagers.getInstance().PersonManager.saveFaces({directoryId: parentDirId}, persons);
    await mediaRepository.remove(indexedMedia);
  }

  private checkSavingReady(): void {

    if (!this.savingQueue?.length && this.SavingReady) {
      const pr = this.SavingReadyPR;
      this.SavingReady = null;
      this.SavingReadyPR = null;
      this.savingQueue = [];
      if (pr) {
        pr();
      }
    }
  }

  /**
   * The scanned metadata, with null for every value that the DB has but the file no longer has.
   * TypeORM leaves a column unchanged when its value is undefined, so e.g. a caption removed from the file would stay.
   */
  private static withRemovedAsNull<T extends object>(saved: T, scanned: T): T {
    const ret = {...scanned} as Record<string, unknown>;
    for (const [key, value] of Object.entries(saved)) {
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        // embedded entities (size, cameraData, positionData, GPSData)
        ret[key] = IndexingManager.withRemovedAsNull(value, ret[key] ?? {});
      } else if (ret[key] === undefined) {
        if (value == null) {
          delete ret[key]; // empty in the DB too: nothing to change
        } else {
          ret[key] = null;
        }
      }
    }
    return ret as T;
  }

  private async saveChunk<T extends ObjectLiteral>(
    repository: Repository<T>,
    entities: T[],
    size: number
  ): Promise<T[]> {
    if (entities.length === 0) {
      return [];
    }
    if (entities.length < size) {
      return await repository.save(entities);
    }
    let list: T[] = [];
    for (let i = 0; i < entities.length / size; i++) {
      list = list.concat(
        await repository.save(entities.slice(i * size, (i + 1) * size))
      );
    }
    return list;
  }
}
