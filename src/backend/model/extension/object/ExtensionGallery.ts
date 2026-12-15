import {Brackets, FindOptionsWhere} from 'typeorm';
import {ExtensionSession, IExtensionGallery, IExtensionMediaRepository} from '../IExtension';
import {ExtensionSessions} from './ExtensionSessions';
import {MediaEntity} from '../../database/enitites/MediaEntity';
import {ObjectManagers} from '../../ObjectManagers';
import {ExtensionError} from '../../../../common/entities/extension/ExtensionError';
import {ProjectPath} from '../../../ProjectPath';
import {ContextUser, SessionContext} from '../../SessionContext';
import {SessionManager} from '../../database/SessionManager';
import {SQLConnection} from '../../database/SQLConnection';
import {Utils} from '../../../../common/Utils';
import {DirectoryPathDTO, ParentDirectoryDTO} from '../../../../common/entities/DirectoryDTO';
import {FaceRegion} from '../../../../common/entities/PhotoDTO';
import {DirectoryAccessTypes} from '../../DirectoryAccess';
import {PhotoProcessing} from '../../fileaccess/fileprocessing/PhotoProcessing';
import {Config} from '../../../../common/config/private/Config';
import {MediaDTOUtils} from '../../../../common/entities/MediaDTO';
import {PersonDTO} from '../../../../common/entities/PersonDTO';
import {AlbumBaseDTO} from '../../../../common/entities/album/AlbumBaseDTO';
import {UserRoles} from '../../../../common/entities/UserDTO';

/** The most media a gallery helper or repository call takes at once. */
const LIMIT = 1000;
// SQLite allows 32766 bound values (999 before 3.32); the projection adds its own
const CHUNK = 500;

export class ExtensionGallery implements IExtensionGallery {

  public systemSession(): ExtensionSession {
    // no projection and no directory restriction: like a user without allow and block lists
    const context = new SessionContext();
    context.user = {id: 0, name: 'system', role: UserRoles.Admin, projectionKey: SessionManager.NO_PROJECTION_KEY} satisfies ContextUser;
    return ExtensionSessions.wrap(context);
  }

  public getSession(context: SessionContext): ExtensionSession {
    return ExtensionSessions.wrap(context);
  }

  public getDbId(): Promise<string> {
    return SQLConnection.getDbId();
  }

  public async getMedia(session: ExtensionSession, path: string): Promise<MediaEntity> {
    return (await this.getMediaList(session, [path]))[0];
  }

  public async getMediaList(session: ExtensionSession, paths: string[]): Promise<MediaEntity[]> {
    const context = ExtensionSessions.unwrap(session);
    if (paths.length > LIMIT) {
      throw new ExtensionError(400, `At most ${LIMIT} media at once`);
    }
    const normalized = paths.map(p => typeof p === 'string' ? ProjectPath.normalizeRequestPath(p) : null);
    const media = await ObjectManagers.getInstance().GalleryManager.getMediaList(context, normalized.map(p => p ?? ''));
    // a path outside the media folder, a missing and a hidden media look the same, so paths can't be probed
    const missing = media.findIndex((m, i) => !m || normalized[i] === null);
    if (missing !== -1) {
      throw new ExtensionError(404, 'Media not found: ' + paths[missing]);
    }
    return media as MediaEntity[];
  }

  public async getThumbnail(session: ExtensionSession, path: string, minSize = 0): Promise<string> {
    const media = await this.getMedia(session, path);
    const sizes = [...Config.Media.Photo.thumbnailSizes].sort((a, b) => a - b);
    return await PhotoProcessing.generateMediaThumbnail(media, sizes.find(s => s >= minSize) ?? sizes[sizes.length - 1]);
  }

  public getMediaRepository(session: ExtensionSession): IExtensionMediaRepository {
    return new ExtensionMediaRepository(ExtensionSessions.unwrap(session));
  }

  /**
   * Like the app's directory listing (GalleryMWs.listDirectory), but from the DB only: it never reads the disk or indexes.
   */
  public async getDirectory(session: ExtensionSession, path: string): Promise<ParentDirectoryDTO> {
    const context = ExtensionSessions.unwrap(session);
    const dirPath = typeof path === 'string' ? ProjectPath.normalizeRequestPath(path) : null;
    // outside the media folder, missing, not indexed and not available look the same, so paths can't be probed
    const notFound = new ExtensionError(404, 'Directory not found: ' + path);
    if (dirPath === null) {
      throw notFound;
    }
    const access = await context.directoryAccess.getAccess(dirPath);
    if (access === DirectoryAccessTypes.none) {
      throw notFound;
    }
    let dir: ParentDirectoryDTO | null;
    try {
      dir = await ObjectManagers.getInstance().GalleryManager.listDirectory(context, dirPath, undefined, undefined, {
        allowIndexing: false,
        // parents only show the way to the available directories
        withMetaFiles: access === DirectoryAccessTypes.available
      });
    } catch {
      // not indexed
      throw notFound;
    }
    if (!dir) {
      throw notFound;
    }
    if (Config.Media.Video.enabled === false) {
      dir.media = dir.media.filter(m => !MediaDTOUtils.isVideo(m));
    }
    return dir;
  }

  public async getPersons(session: ExtensionSession): Promise<PersonDTO[]> {
    const context = ExtensionSessions.unwrap(session);
    ExtensionGallery.requireRole(context, Config.Faces.readAccessMinRole, 'persons');
    // a copy: the manager caches the list
    return Utils.clone(await ObjectManagers.getInstance().PersonManager.getAll(context));
  }

  public async getAlbums(session: ExtensionSession): Promise<AlbumBaseDTO[]> {
    const context = ExtensionSessions.unwrap(session);
    ExtensionGallery.requireRole(context, Config.Album.readAccessMinRole, 'albums');
    if (Config.Album.enabled === false) {
      return [];
    }
    // a copy: the manager caches the list
    return Utils.clone(await ObjectManagers.getInstance().AlbumManager.getAll(context));
  }

  /**
   * The same role setting that guards the app's own route of the data.
   */
  private static requireRole(context: SessionContext, minRole: UserRoles, what: string): void {
    if (context.user.role < minRole) {
      throw new ExtensionError(403, `Not allowed to see the ${what}`);
    }
  }
}

/**
 * Media table access through the projection of a session, see {@link IExtensionMediaRepository}.
 */
export class ExtensionMediaRepository implements IExtensionMediaRepository {
  private readonly changedDirs = new Map<number, DirectoryPathDTO>();

  /**
   * @param context the session whose projection applies
   * @param deferInvalidation collect the changed directories until {@link invalidateChanged}
   * (a media route invalidates once, after its callback), instead of invalidating after every call
   */
  constructor(private readonly context: SessionContext,
              private readonly deferInvalidation = false) {
  }

  public async find(where?: FindOptionsWhere<MediaEntity> | FindOptionsWhere<MediaEntity>[],
                    options: { skip?: number, take?: number } = {}): Promise<MediaEntity[]> {
    const connection = await SQLConnection.getConnection();
    const qb = connection.getRepository(MediaEntity).createQueryBuilder('media')
      .innerJoinAndSelect('media.directory', 'directory');
    if (where) {
      qb.where(new Brackets(b => b.where(where)));
    }
    if (this.context.projectionQuery) {
      qb.andWhere(this.context.projectionQuery);
    }
    // a media has one directory, so the joined rows can be limited directly
    return await qb.orderBy('media.id')
      .offset(options.skip ?? 0)
      .limit(Math.min(options.take ?? LIMIT, LIMIT))
      .getMany();
  }

  public async save(media: MediaEntity | MediaEntity[]): Promise<void> {
    const list = Array.isArray(media) ? media : [media];
    const current = await this.loadVisible(list);
    const changedFaces: { name: string, mediaId: number }[] = [];
    const changedFacesOf: number[] = [];
    // the last one wins if a media is listed more than once
    for (const m of new Map(list.map(l => [l.id, l])).values()) {
      const entity = current.get(m.id)!;
      const oldNames = ExtensionMediaRepository.faceNames(entity.metadata.faces);
      // only the metadata: the name and the directory come from the disk
      entity.metadata = m.metadata;
      const names = ExtensionMediaRepository.faceNames(m.metadata.faces);
      // cached for search, like indexing does
      entity.metadata.persons = [...new Set(names)];
      entity.metadata.personsLength = entity.metadata.persons.length;
      if (!Utils.equalsFilter([...oldNames].sort(), [...names].sort())) {
        changedFacesOf.push(m.id);
        changedFaces.push(...names.map(name => ({name, mediaId: m.id})));
      }
    }
    const connection = await SQLConnection.getConnection();
    await connection.transaction(async (em) => {
      for (const chunk of Utils.chunkArrays([...current.values()], 100)) {
        await em.save(chunk);
      }
    });
    if (changedFacesOf.length > 0) {
      await ObjectManagers.getInstance().PersonManager.saveFaces({mediaIds: changedFacesOf}, changedFaces);
    }
    await this.changed([...current.values()]);
  }

  public async delete(media: MediaEntity | MediaEntity[]): Promise<void> {
    const current = await this.loadVisible(Array.isArray(media) ? media : [media]);
    const connection = await SQLConnection.getConnection();
    await connection.transaction(async (em) => {
      for (const ids of Utils.chunkArrays([...current.keys()], CHUNK)) {
        await em.delete(MediaEntity, ids);
      }
    });
    await this.changed([...current.values()]);
  }

  /**
   * Invalidates the caches of the directories that changed since the last call.
   */
  public async invalidateChanged(...extraDirs: (DirectoryPathDTO & { id: number })[]): Promise<void> {
    for (const dir of extraDirs) {
      this.changedDirs.set(dir.id, dir);
    }
    const dirs = [...this.changedDirs.values()];
    this.changedDirs.clear();
    for (const dir of dirs) {
      await ObjectManagers.getInstance().onDataChange(dir);
    }
  }

  private static faceNames(faces: FaceRegion[] | undefined): string[] {
    return (faces || []).map(f => f.name);
  }

  /**
   * The current DB rows of the media, by id, if the session may see every one of them.
   */
  private async loadVisible(list: MediaEntity[]): Promise<Map<number, MediaEntity>> {
    if (list.length > LIMIT) {
      throw new ExtensionError(400, `At most ${LIMIT} media at once`);
    }
    if (list.some(m => typeof m?.id !== 'number')) {
      throw new Error('Every media needs its id');
    }
    const ids = [...new Set(list.map(m => m.id))];
    const connection = await SQLConnection.getConnection();
    const current = new Map<number, MediaEntity>();
    for (const chunk of Utils.chunkArrays(ids, CHUNK)) {
      const qb = connection.getRepository(MediaEntity).createQueryBuilder('media')
        .innerJoinAndSelect('media.directory', 'directory')
        .where('media.id IN (:...ids)', {ids: chunk});
      if (this.context.projectionQuery) {
        qb.andWhere(this.context.projectionQuery);
      }
      for (const m of await qb.getMany()) {
        current.set(m.id, m);
      }
    }
    if (current.size !== ids.length) {
      // a hidden media looks like a missing one
      throw new ExtensionError(404, 'Media not found');
    }
    return current;
  }

  private async changed(media: MediaEntity[]): Promise<void> {
    for (const m of media) {
      this.changedDirs.set(m.directory.id, m.directory);
    }
    if (!this.deferInvalidation) {
      await this.invalidateChanged();
    }
  }
}
