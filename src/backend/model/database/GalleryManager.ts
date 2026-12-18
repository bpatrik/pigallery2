import {ReIndexingSensitivity} from '../../../common/config/Enums';
import {ParentDirectoryDTO, SubDirectoryDTO,} from '../../../common/entities/DirectoryDTO';
import * as path from 'node:path';
import * as fs from 'node:fs';
import {DirectoryEntity} from './enitites/DirectoryEntity';
import {SQLConnection} from './SQLConnection';
import {PhotoEntity} from './enitites/PhotoEntity';
import {ProjectPath} from '../../ProjectPath';
import {Config} from '../../../common/config/private/Config';
import {DataSource} from 'typeorm';
import {MediaEntity} from './enitites/MediaEntity';
import {VideoEntity} from './enitites/VideoEntity';
import {Logger} from '../../Logger';
import {ObjectManagers} from '../ObjectManagers';
import {DuplicatesDTO} from '../../../common/entities/DuplicatesDTO';
import {DiskManager} from '../fileaccess/DiskManager';
import {SessionContext} from '../SessionContext';
import {FileEntity} from './enitites/FileEntity';
import {Utils} from '../../../common/Utils';
import {ServerPG2ConfMap} from '../../../common/PG2ConfMap';

const LOG_TAG = '[GalleryManager]';

/**
 * The slow, occasional parts of listing a directory, for the server timing. Only set if they happened.
 */
export interface ListingStats {
  indexingMs?: number; // the listing had to wait for the (re)indexing
  covers?: number; // number of directories whose cover (and the rest of their cache) was not ready
  coversMs?: number;
}

export class GalleryManager {
  public static parseRelativeDirPath(relativeDirectoryName: string): {
    name: string;
    parent: string;
  } {
    relativeDirectoryName = DiskManager.normalizeDirPath(
      relativeDirectoryName
    );
    return {
      name: path.basename(relativeDirectoryName),
      parent: path.join(path.dirname(relativeDirectoryName), path.sep),
    };
  }

  public async listDirectory(
    session: SessionContext,
    relativeDirectoryName: string,
    knownLastModified?: number,
    knownLastScanned?: number,
    options: {
      allowIndexing?: boolean, // if false, only the DB is used, the directory is never (re)indexed
      withMetaFiles?: boolean, // if false, metafiles are not listed (the directory content is not available)
      stats?: ListingStats // filled during the listing
    } = {}
  ): Promise<ParentDirectoryDTO | null> {
    const directoryPath = GalleryManager.parseRelativeDirPath(
      relativeDirectoryName
    );
    const withMetaFiles = options.withMetaFiles !== false;

    const connection = await SQLConnection.getConnection();
    const dir = await this.getDirIdAndTime(connection, directoryPath.name, directoryPath.parent);
    const stats = options.stats ?? {};
    const getDir = (id: number) => this.getParentDirFromId(connection, session, id, withMetaFiles, stats);
    const indexDir = async (waitForSave?: boolean): Promise<ParentDirectoryDTO> => {
      const start = performance.now();
      const indexed = await ObjectManagers.getInstance().IndexingManager.indexDirectory(relativeDirectoryName, waitForSave);
      stats.indexingMs = performance.now() - start;
      return indexed;
    };

    if (options.allowIndexing === false) {
      if (!dir) {
        throw new Error('Directory is not indexed');
      }
      if (knownLastModified && knownLastScanned &&
        dir.lastModified === knownLastModified && dir.lastScanned === knownLastScanned) {
        return null;
      }
      return await getDir(dir.id);
    }

    if (dir && dir.lastScanned != null) {
      // Return as soon as possible without touching the original data source (hdd)
      // See https://github.com/bpatrik/pigallery2/issues/613
      if (
        Config.Indexing.reIndexingSensitivity === ReIndexingSensitivity.never
      ) {
        if (knownLastModified && knownLastScanned) {
          return null;
        }
        return await getDir(dir.id);
      }

      const absoluteDirectoryName = ProjectPath.resolveInImageFolder(relativeDirectoryName);
      if (!absoluteDirectoryName) {
        throw new Error('Directory is outside of the image folder: ' + relativeDirectoryName);
      }
      const stat = fs.statSync(absoluteDirectoryName);
      const lastModified = DiskManager.calcLastModified(stat);

      // If it seems that the content did not change, do not work on it
      if (
        knownLastModified && knownLastScanned &&
        lastModified === knownLastModified &&
        dir.lastScanned === knownLastScanned
      ) {
        if (
          Config.Indexing.reIndexingSensitivity === ReIndexingSensitivity.low
        ) {
          return null;
        }
        if (
          Date.now() - dir.lastScanned <= Config.Indexing.cachedFolderTimeout &&
          Config.Indexing.reIndexingSensitivity === ReIndexingSensitivity.medium
        ) {
          return null;
        }
      }

      if (dir.lastModified !== lastModified) {
        Logger.silly(LOG_TAG, 'Reindexing reason: lastModified mismatch: known: ' + dir.lastModified + ', current:' + lastModified);
        // Need to wait for save, then return a DB-based result with projection
        await indexDir(true);
        return await getDir(dir.id);

      }

      // not indexed since a while, index it lazily
      if (
        (Date.now() - dir.lastScanned > Config.Indexing.cachedFolderTimeout &&
          Config.Indexing.reIndexingSensitivity >= ReIndexingSensitivity.medium) ||
        Config.Indexing.reIndexingSensitivity >= ReIndexingSensitivity.high
      ) {
        // on the fly reindexing
        Logger.silly(LOG_TAG, 'lazy reindexing reason: cache timeout: lastScanned: ' + (Date.now() - dir.lastScanned) +
          'ms ago, cachedFolderTimeout:' + Config.Indexing.cachedFolderTimeout);
        ObjectManagers.getInstance()
          .IndexingManager.indexDirectory(relativeDirectoryName)
          .catch(console.error);
      }
      return await getDir(dir.id);
    }

    // never scanned (deep indexed), do it and return with it
    Logger.silly(LOG_TAG, 'Reindexing reason: never scanned');
    if (session?.projectionQuery) {
      // Save must be completed to query with projection
      await indexDir(true);
      const connection = await SQLConnection.getConnection();
      const dir = await this.getDirIdAndTime(connection, directoryPath.name, directoryPath.parent);
      if (!dir) {
        throw new Error('Directory is not indexed');
      }
      return await getDir(dir.id);
    }
    const indexed = await indexDir();
    if (indexed && !withMetaFiles) {
      indexed.metaFile = [];
    }
    return indexed;
  }

  async countDirectories(): Promise<number> {
    const connection = await SQLConnection.getConnection();
    return await connection
      .getRepository(DirectoryEntity)
      .createQueryBuilder('directory')
      .getCount();
  }

  async countMediaSize(): Promise<number> {
    const connection = await SQLConnection.getConnection();
    const row = await connection
      .getRepository(MediaEntity)
      .createQueryBuilder('media')
      .select('SUM(media.metadata.fileSize)', 'sum')
      .getRawOne<{ sum: number | null }>();
    return row?.sum || 0;
  }

  async countPhotos(): Promise<number> {
    const connection = await SQLConnection.getConnection();
    return await connection
      .getRepository(PhotoEntity)
      .createQueryBuilder('directory')
      .getCount();
  }

  async countVideos(): Promise<number> {
    const connection = await SQLConnection.getConnection();
    return await connection
      .getRepository(VideoEntity)
      .createQueryBuilder('directory')
      .getCount();
  }

  public async getPossibleDuplicates(): Promise<DuplicatesDTO[]> {
    const connection = await SQLConnection.getConnection();
    const mediaRepository = connection.getRepository(MediaEntity);

    let duplicates = await mediaRepository
      .createQueryBuilder('media')
      .innerJoin(
        (query) =>
          query
            .from(MediaEntity, 'innerMedia')
            .select([
              'innerMedia.name as name',
              'innerMedia.metadata.fileSize as fileSize',
              'count(*)',
            ])
            .groupBy('innerMedia.name, innerMedia.metadata.fileSize')
            .having('count(*)>1'),
        'innerMedia',
        'media.name=innerMedia.name AND media.metadata.fileSize = innerMedia.fileSize'
      )
      .innerJoinAndSelect('media.directory', 'directory')
      .orderBy('media.name, media.metadata.fileSize')
      .limit(Config.Duplicates.listingLimit)
      .getMany();

    const duplicateParis: DuplicatesDTO[] = [];
    const processDuplicates = (
      duplicateList: MediaEntity[],
      equalFn: (a: MediaEntity, b: MediaEntity) => boolean,
      checkDuplicates = false
    ): void => {
      let i = duplicateList.length - 1;
      while (i >= 0) {
        const list = [duplicateList[i]];
        let j = i - 1;
        while (j >= 0 && equalFn(duplicateList[i], duplicateList[j])) {
          list.push(duplicateList[j]);
          j--;
        }
        i = j;
        // if we cut the select list with the SQL LIMIT, filter unpaired media
        if (list.length < 2) {
          continue;
        }
        if (checkDuplicates) {
          // ad to group if one already existed
          const foundDuplicates = duplicateParis.find(
            (dp): boolean =>
              !!dp.media.find(
                (m): boolean => !!list.find((lm): boolean => lm.id === m.id)
              )
          );
          if (foundDuplicates) {
            list.forEach((lm): void => {
              if (
                foundDuplicates.media.find((m): boolean => m.id === lm.id)
              ) {
                return;
              }
              foundDuplicates.media.push(lm);
            });
            continue;
          }
        }

        duplicateParis.push({media: list});
      }
    };

    processDuplicates(
      duplicates,
      (a, b): boolean =>
        a.name === b.name && a.metadata.fileSize === b.metadata.fileSize
    );

    duplicates = await mediaRepository
      .createQueryBuilder('media')
      .innerJoin(
        (query) =>
          query
            .from(MediaEntity, 'innerMedia')
            .select([
              'innerMedia.metadata.creationDate as creationDate',
              'innerMedia.metadata.fileSize as fileSize',
              'count(*)',
            ])
            .groupBy(
              'innerMedia.metadata.creationDate, innerMedia.metadata.fileSize'
            )
            .having('count(*)>1'),
        'innerMedia',
        'media.metadata.creationDate=innerMedia.creationDate AND media.metadata.fileSize = innerMedia.fileSize'
      )
      .innerJoinAndSelect('media.directory', 'directory')
      .orderBy('media.metadata.creationDate, media.metadata.fileSize')
      .limit(Config.Duplicates.listingLimit)
      .getMany();

    processDuplicates(
      duplicates,
      (a, b): boolean =>
        a.metadata.creationDate === b.metadata.creationDate &&
        a.metadata.fileSize === b.metadata.fileSize,
      true
    );

    return duplicateParis;
  }

  /**
   * Returns with the directories only, does not include media or metafiles
   */
  public async selectDirStructure(
    relativeDirectoryName: string
  ): Promise<DirectoryEntity | null> {
    const directoryPath = GalleryManager.parseRelativeDirPath(
      relativeDirectoryName
    );
    const connection = await SQLConnection.getConnection();
    const query = connection
      .getRepository(DirectoryEntity)
      .createQueryBuilder('directory')
      .where('directory.name = :name AND directory.path = :path', {
        name: directoryPath.name,
        path: directoryPath.parent,
      })
      .leftJoinAndSelect('directory.directories', 'directories');

    return await query.getOne();
  }

  /**
   * Sets cover for the directories and caches them in the DB
   */
  public async fillCacheForSubDirs(
    connection: DataSource,
    session: SessionContext,
    dirs: SubDirectoryDTO[],
    stats: ListingStats = {}
  ): Promise<void> {
    await this.fillMissingCache(connection, session, dirs, stats);
    for (const dir of dirs) {
      dir.media = [];
      dir.isPartial = true;
    }
  }

  private async fillMissingCache(
    connection: DataSource,
    session: SessionContext,
    dirs: (SubDirectoryDTO | DirectoryEntity)[],
    stats: ListingStats
  ): Promise<void> {
    const missing = dirs.filter(d => !d.cache?.valid);
    if (missing.length === 0) {
      return;
    }
    const start = performance.now();
    const caches = await ObjectManagers.getInstance().ProjectedCacheManager.setAndGetCacheForDirectories(connection, session, missing);
    missing.forEach((dir, i) => {
      dir.cache = caches[i];
    });
    stats.covers = (stats.covers ?? 0) + missing.length;
    stats.coversMs = (stats.coversMs ?? 0) + performance.now() - start;
  }

  /**
   * Splits a media path (relative to the media folder) into the columns it is stored in.
   */
  public static splitMediaPath(mediaPath: string): { fileName: string, directoryName: string, directoryParent: string } {
    const dirRelPath = path.dirname(mediaPath);
    return {
      fileName: path.basename(mediaPath),
      directoryName: path.basename(dirRelPath),
      directoryParent: path.join(path.dirname(dirRelPath), path.sep)
    };
  }

  async getMedia(session: SessionContext, mediaPath: string): Promise<MediaEntity | null> {
    // Validate media is available under projectionQuery
    const {fileName, directoryName, directoryParent} = GalleryManager.splitMediaPath(mediaPath);

    const connection = await SQLConnection.getConnection();
    const qb = connection
      .getRepository(MediaEntity)
      .createQueryBuilder('media')
      .innerJoinAndSelect('media.directory', 'directory')
      .where('media.name = :name', {name: fileName})
      .andWhere('directory.name = :dname AND directory.path = :dpath', {dname: directoryName, dpath: directoryParent});
    if (session.projectionQuery) {
      qb.andWhere(session.projectionQuery);
    }
    return await qb.getOne();
  }

  /**
   * The media of the paths (normalised, relative to the media folder), in the same order, with the projection of the session.
   * Null for a path that does not exist or is hidden by the projection.
   * Batched: one query for the directories and one for the media per chunk, no tuple IN (not portable).
   */
  async getMediaList(session: SessionContext, mediaPaths: string[]): Promise<(MediaEntity | null)[]> {
    // SQLite allows 32766 bound values (999 before 3.32); the projection adds its own, so a chunk stays well below
    const chunkSize = 250;
    const wanted = mediaPaths.map(p => GalleryManager.splitMediaPath(p));
    const dirKey = (name: string, parent: string): string => parent + '\0' + name;
    const connection = await SQLConnection.getConnection();

    const dirIds = new Map<string, number>();
    const dirs = [...new Map(wanted.map(w => [dirKey(w.directoryName, w.directoryParent), w])).values()];
    for (const chunk of Utils.chunkArrays(dirs, chunkSize)) {
      const qb = connection.getRepository(DirectoryEntity).createQueryBuilder('directory')
        .select(['directory.id', 'directory.name', 'directory.path']);
      chunk.forEach((d, i) => qb.orWhere(`(directory.name = :dname${i} AND directory.path = :dpath${i})`,
        {['dname' + i]: d.directoryName, ['dpath' + i]: d.directoryParent}));
      for (const d of await qb.getMany()) {
        dirIds.set(dirKey(d.name, d.path), d.id);
      }
    }

    const found = new Map<string, MediaEntity>();
    const mediaKey = (dirId: number, name: string): string => dirId + '/' + name;
    const existing = wanted.filter(w => dirIds.has(dirKey(w.directoryName, w.directoryParent)));
    for (const chunk of Utils.chunkArrays(existing, chunkSize)) {
      const qb = connection.getRepository(MediaEntity).createQueryBuilder('media')
        .innerJoinAndSelect('media.directory', 'directory')
        .where('directory.id IN (:...dirIds)', {dirIds: [...new Set(chunk.map(w => dirIds.get(dirKey(w.directoryName, w.directoryParent))))]})
        .andWhere('media.name IN (:...names)', {names: [...new Set(chunk.map(w => w.fileName))]});
      if (session.projectionQuery) {
        qb.andWhere(session.projectionQuery);
      }
      // the IN lists may match other (directory, name) pairs too; only the wanted ones are looked up below
      for (const m of await qb.getMany()) {
        found.set(mediaKey(m.directory.id, m.name), m);
      }
    }

    return wanted.map(w => {
      const dirId = dirIds.get(dirKey(w.directoryName, w.directoryParent));
      return dirId === undefined ? null : found.get(mediaKey(dirId, w.fileName)) ?? null;
    });
  }

  async authoriseMedia(session: SessionContext, mediaPath: string) {
    // If no projection set for session, proceed
    if (!session?.projectionQuery) {
      return true;
    }

    // Validate media is available under projectionQuery
    const {fileName, directoryName, directoryParent} = GalleryManager.splitMediaPath(mediaPath);

    const connection = await SQLConnection.getConnection();
    const qb = connection
      .getRepository(MediaEntity)
      .createQueryBuilder('media')
      .innerJoin('media.directory', 'directory')
      .where('media.name = :name', {name: fileName})
      .andWhere('directory.name = :dname AND directory.path = :dpath', {dname: directoryName, dpath: directoryParent})
      .andWhere(session.projectionQuery);

    const count = await qb.getCount();

    return count !== 0;
  }

  /**
   * Metafiles belong to their directory: they are available if the directory is available (see DirectoryAccess).
   * The server side only files are never available.
   */
  async authoriseMetaFile(session: SessionContext, p: string): Promise<boolean> {
    // Some file systems open the same file with other cases or with invisible characters in its name: localeCompare ignores these too
    const fileName = path.basename(p);
    if (Object.keys(ServerPG2ConfMap).some(name => name.localeCompare(fileName, 'en', {sensitivity: 'base'}) === 0)) {
      return false;
    }
    return session.directoryAccess.isAvailable(path.dirname(p));
  }

  protected async getDirIdAndTime(connection: DataSource, name: string, path: string): Promise<{
    id: number,
    lastScanned?: number | null,
    lastModified: number
  } | null> {
    return await connection
      .getRepository(DirectoryEntity)
      .createQueryBuilder('directory')
      .where('directory.name = :name AND directory.path = :path', {
        name: name,
        path: path,
      })
      .select([
        'directory.id',
        'directory.lastScanned',
        'directory.lastModified',
      ]).getOne();
  }

  protected async getParentDirFromId(
    connection: DataSource,
    session: SessionContext,
    partialDirId: number,
    withMetaFiles = true,
    stats: ListingStats = {}
  ): Promise<ParentDirectoryDTO> {

    const query = connection
      .getRepository(DirectoryEntity)
      .createQueryBuilder('directory')
      .where('directory.id = :id', {
        id: partialDirId
      })
      .leftJoinAndSelect('directory.cache', 'cache', 'cache.projectionKey = :pk AND cache.valid = 1', {pk: session.user.projectionKey});


    try {
      const dir = await query.getOne();
      if (!dir) {
        throw new Error('Directory not found: ' + partialDirId);
      }

      await this.fillMissingCache(connection, session, [dir], stats);

      const dirQuery = connection
        .getRepository(DirectoryEntity)
        .createQueryBuilder('directories')
        .where('directories.parent = :id', {id: partialDirId})
        .leftJoinAndSelect('directories.cache', 'dcache', 'dcache.projectionKey = :pk AND dcache.valid = 1', {pk: session.user.projectionKey})
        .leftJoinAndSelect('dcache.cover', 'dcover')
        .leftJoinAndSelect('dcover.directory', 'dcoverDirectory')
        .select([
          'directories',
          'dcache',
          'dcover.name',
          'dcoverDirectory.name',
          'dcoverDirectory.path',
        ]);

      // search does not return a directory if that is recursively having 0 media
      // gallery listing should otherwise, we won't be able to trigger lazy indexing.
      // The media allow/block list only filters media, directories are hidden by the directory allow/block list
      dir.directories = await dirQuery.getMany();

      if (dir.directories) {
        await this.fillCacheForSubDirs(connection, session, dir.directories, stats);
      }
      // directory allow/block list, needs the cache to be filled
      dir.directories = await session.directoryAccess.filterSubDirectories(dir, dir.directories);

      const mQuery = connection.getRepository(MediaEntity)
        .createQueryBuilder('media')
        .leftJoin('media.directory', 'directory')
        .where('media.directory = :id', {
          id: partialDirId
        });
      if (session.projectionQuery) {
        mQuery.andWhere(session.projectionQuery);
      }
      dir.media = await mQuery.getMany();

      // Separate query for meta files
      dir.metaFile = [];
      if (
        withMetaFiles && (Config.MetaFile.gpx === true ||
        Config.MetaFile.pg2conf === true ||
        Config.MetaFile.markdown === true)
      ) {
        const metaFileQuery = connection
          .getRepository(FileEntity)
          .createQueryBuilder('metaFile')
          .where('metaFile.directory = :id', {id: partialDirId});

        dir.metaFile = await metaFileQuery.getMany();
      }

      return dir;
    } catch (e) {
      Logger.error(LOG_TAG, 'Failed to get parent directory: ' + String(e));
      Logger.debug(LOG_TAG, query.getQuery(), query.getParameters());
      throw e;
    }
  }
}
