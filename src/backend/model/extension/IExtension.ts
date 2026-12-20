import * as express from 'express';
import {NextFunction, Request, Response} from 'express';
import {PrivateConfigClass} from '../../../common/config/private/PrivateConfigClass';
import {ObjectManagers} from '../ObjectManagers';
import {ProjectPathClass} from '../../ProjectPath';
import {ILogger} from '../../Logger';
import {UserDTO, UserRoles} from '../../../common/entities/UserDTO';
import {ParamsDictionary} from 'express-serve-static-core';
import {DataSource, FindOptionsWhere} from 'typeorm';
import {DynamicConfig} from '../../../common/entities/DynamicConfig';
import {MediaDTOWithThPath} from '../messenger/Messenger';
import {PhotoMetadata} from '../../../common/entities/PhotoDTO';
import {VideoMetadata} from '../../../common/entities/VideoDTO';
import {MediaRendererInput, SvgRendererInput} from '../fileaccess/PhotoWorker';
import {SearchQueryDTO} from '../../../common/entities/SearchQueryDTO';
import {SearchResultDTO} from '../../../common/entities/SearchResultDTO';
import {CoverPhotoDTOWithID} from '../database/CoverManager';
import {DirectoryPathDTO, ParentDirectoryDTO} from '../../../common/entities/DirectoryDTO';
import {PersonDTO} from '../../../common/entities/PersonDTO';
import {AlbumBaseDTO} from '../../../common/entities/album/AlbumBaseDTO';
import {DirectoryScanSettings} from '../fileaccess/DiskManager';
import {SessionContext} from '../SessionContext';
import {
  UIActionAfter,
  UIFormData,
  UIFormDTO,
  UIGalleryActionBase,
  UIMediaActionBase,
  UIPageBase,
  UISectionBase
} from '../../../common/entities/extension/IClientUIConfig';
import {MediaEntity} from '../database/enitites/MediaEntity';
import {VideoConverterInput} from '../fileaccess/VideoConverterWorker';
import {ProjectedDirectoryCacheEntity} from '../database/enitites/ProjectedDirectoryCacheEntity';
import {IExtensionEvent} from '../../../common/entities/extension/IExtensionEvent';

export type {IExtensionAfterEventHandler, IExtensionBeforeEventHandler, IExtensionEvent} from '../../../common/entities/extension/IExtensionEvent';

/**
 * The steps of the app that extensions can hook into, see {@link IExtensionEvent}.
 * Indexing events (`DiskManager`, `MetadataLoader`, `IndexingManager`) only run while a folder is indexed: reindex to see their effect.
 */
export interface IExtensionEvents {
  gallery: {
    /**
     * Events of albums
     */
    AlbumManager: {
      /**
       * An admin (or the album write role) deletes an album, e.g. on the Albums page. Input: the id of the album.
       * `before` still finds the album in the DB; `after` only runs if it was deleted.
       */
      deleteAlbum: IExtensionEvent<[id: number], void>;
    },
    /**
     * Searching the gallery, for the user of the session.
     */
    SearchManager: {
      /**
       * Runs a search, for the search page and for downloading its result as a zip. Not for what only needs a part of the result
       * or its size: the count and cover of albums, the random link and the *Top pick* job.
       * `after` can add media to `output.media`, e.g. photos that look like the searched text. DANGEROUS: the app doesn't check them
       * again, so load them with `extension.gallery` and {@link IExtensionGallery.getSession}, which only return what the user may see.
       * Set `relevance` on the media, a number from 0 to 1 (the best match), to rank them: the result is then sorted by relevance, the best
       * match first, and grouped in steps of 10% (e.g. "80% - 90%"). The user can still choose another sorting and grouping.
       * Media without a relevance count as 0, also the app's own matches: give those one too, usually 1.
       * The user waits for it, and an error fails the search: catch your own errors and return the `output` as it was.
       */
      search: IExtensionEvent<[session: SessionContext, query: SearchQueryDTO], SearchResultDTO>;
      /**
       * Every query before it turns into SQL, wherever one runs: the search page, its zip, the count and cover of albums, the random link,
       * *Top pick* and the search of a sharing. Use `after` to replace your own search term in `output`, e.g. `similar:(red car)`.
       * The app reads a keyword it doesn't know as one `any_text` search with the value `similar:(red car)`, anywhere in the query tree.
       * Replace it with any other query, usually `{type: SearchQueryTypes.media_paths, paths: ['2024/Trip/IMG_1.jpg', …], negate}`:
       * tens of thousands of paths are fine, an empty list matches nothing. Keep the `negate` of the replaced search.
       * The app applies what the user may see on top. You get a copy of the query, so you can change it.
       *
       * It runs very often (for the guest of a sharing on every request, e.g. every thumbnail): return at once if your term is not in the query,
       * and cache what you look up. An error fails the search, or the request of the guest.
       * The app keeps the counts and covers of albums, and of the folders a guest sees, until photos change: they can be behind your data.
       * Don't use your term in the allow and block lists of users, or negated in a sharing: without your extension it would not hide what it should.
       */
      prepareQuery: IExtensionEvent<[query: SearchQueryDTO], SearchQueryDTO>;
    },
    /**
     * Picking the cover photo of a folder or an album, for the user of the session. Return `null` for no cover.
     */
    CoverManager: {
      getCoverForAlbum: IExtensionEvent<[session: SessionContext, {
        searchQuery: SearchQueryDTO;
      }], CoverPhotoDTOWithID | null>;
      getCoverForDirectory: IExtensionEvent<[
        session: SessionContext, {
          id: number;
          name: string;
          path: string;
        }], CoverPhotoDTOWithID | null>
    },
    /**
     * The per-user cache of a folder: its media counts, dates and cover, by what the user may see.
     */
    ProjectedCacheManager: {
      /**
       * Clears the caches (counts, covers) of a folder and every parent, e.g. after the folder was indexed.
       */
      invalidateDirectoryCache: IExtensionEvent<[DirectoryPathDTO], void>;
      /**
       * Computes the cache of a folder for the user of the session, when it isn't cached yet:
       * the number of photos and videos, their dates and the cover.
       */
      getCacheForDirectory: IExtensionEvent<[connection: DataSource, session: SessionContext, dir: {
        id: number,
        name: string,
        path: string
      }], ProjectedDirectoryCacheEntity>;
    },
    VideoConverter: {
      /**
       * Converts a video with ffmpeg (transcoding to the configured format and size).
       */
      convert: IExtensionEvent<[VideoConverterInput], void>
    },
    ImageRenderer: {
      /**
       * Renders a thumbnail or a resized photo with sharp, from a media file or an SVG.
       */
      render: IExtensionEvent<[MediaRendererInput | SvgRendererInput], void>
    },
    /**
     * Reads the metadata (EXIF, IPTC, XMP, ...) of a photo or video while indexing. Input: the absolute path of the file.
     */
    MetadataLoader: {
      loadVideoMetadata: IExtensionEvent<[fullPath: string], VideoMetadata>,
      loadPhotoMetadata: IExtensionEvent<[fullPath: string], PhotoMetadata>
    },
    /**
     * Saves the indexed folders to the DB.
     */
    IndexingManager: {
      /**
       * A folder was indexed and saved to the DB. Nothing to change here: use `after`, e.g. to queue its new photos for your own work.
       * Input: the folder as it was read from the disk, with its photos, videos and sub-folders (those have no content, they are indexed on their own).
       * The media have no `id`: find them by path. What is not in the lists any more was deleted. Folders that didn't change are not indexed again.
       * The next folder waits for your handler: start long work (e.g. rendering thumbnails) without awaiting it. An error is only logged.
       */
      directoryIndexed: IExtensionEvent<[directory: ParentDirectoryDTO], void>
    },
    /**
     * Reads a folder from the disk while indexing.
     */
    DiskManager: {
      /** Decides whether a sub-folder is skipped (`true`) while scanning its parent. */
      excludeDir: IExtensionEvent<[{
        name: string,
        parentDirRelativeName: string,
        parentDirAbsoluteName: string
      }], boolean>,
      /** Lists a folder (relative to the media folder): its sub-folders, photos, videos and meta files, with their metadata. */
      scanDirectory: IExtensionEvent<[
        relativeDirectoryName: string,
        DirectoryScanSettings], ParentDirectoryDTO>
    }
  };
}

/**
 * DANGEROUS: the internals of the app, with no projection or media access checks.
 * The managers return everything, also what the user of a request may not see. Prefer the other APIs of {@link IExtensionObject}.
 */
export interface IExtensionApp {
  /** The app's Express app. Routes you add here have no role or access checks; remove them in `cleanUp`. */
  expressApp: express.Express;
  /** The app's managers (gallery, search, indexing, ...). They change between versions without notice. */
  objectManagers: ObjectManagers;
  /** The app's whole config, also the private values (e.g. secrets). Never send it to the browser. */
  config: PrivateConfigClass;
}

/**
 * The session of a request: who asks and what they may see.
 * What a user may see is called their projection: the media left after their allow and block lists
 * ("Allowed/Blocked query" and "Allowed/Blocked directories" of the user or the default ones in the settings)
 * and, for a sharing link, the shared folder or search.
 * Pass it to the `extension.gallery` helpers; it only works with the session object the app gave you.
 */
export interface ExtensionSession {
  readonly user: {
    readonly id: number;
    readonly name: string;
    readonly role: UserRoles;
  };
  /**
   * A hash of the projection (allow and block lists, sharing): the same for every session that may see the same media.
   * Use it as a cache key for data that depends on what the user may see.
   */
  readonly projectionKey: string;
}

/**
 * What a REST callback gets.
 */
export interface ExtensionRequest<B = unknown> {
  /** Route params, e.g. `id` of `/item/:id`. */
  params: ParamsDictionary;
  /** The query string, parsed. */
  query: Request['query'];
  /** The JSON body, `{}` if the request has none. */
  body: B;
  /** The logged-in user (a sharing link is a `LimitedGuest`). */
  user: UserDTO;
  /** Pass it to `extension.gallery`: it only returns what this user may see. */
  session: ExtensionSession;
}

/**
 * What the callback of a public route (`minRole: null`) gets: there is no session.
 */
export type ExtensionPublicRequest<B = unknown> = Omit<ExtensionRequest<B>, 'user' | 'session'> & {
  user: undefined;
  session: undefined;
};

/**
 * What a media route callback gets: the media of the `*mediaPath` of the url, already checked against what the user may see
 * (projection: allow and block lists, sharing).
 */
export interface ExtensionMediaRequest extends ExtensionRequest {
  /**
   * The other params of the path, e.g. `file` of `/hls/*mediaPath/:file`: always one string each (a single path segment),
   * as a media route has no other wildcard. An optional param that is not in the url is missing.
   */
  params: Record<string, string>;
  media: MediaEntity;
  /** Writes through it only touch media the user may see, see {@link IExtensionMediaRepository}. */
  repository: IExtensionMediaRepository;
}

/**
 * What a raw media route callback gets (see {@link IExtensionRESTRoute.mediaRawResponse}): the checked media, its file and the
 * Express `req` and `res` to answer with.
 */
export interface ExtensionMediaRawRequest extends ExtensionRequest {
  /**
   * The other params of the path, e.g. `file` of `/hls/*mediaPath/:file`: always one string each (a single path segment),
   * as a media route has no other wildcard. An optional param that is not in the url is missing.
   */
  params: Record<string, string>;
  media: MediaEntity;
  /** The absolute path of the media file, inside the media folder. The file may be gone since the last indexing. */
  fullPath: string;
  req: Request;
  /** Its `Cache-Control` is already `private, no-cache` (revalidate with the ETag); set your own before sending to change it. */
  res: Response;
}

/**
 * Access to the media table through the projection (allow and block lists, sharing) of a session: it only finds, changes or deletes media the user may see.
 * Every call takes at most 1000 media, and fails as a whole (nothing is written) if one of them is missing or hidden.
 */
export interface IExtensionMediaRepository {
  /**
   * Media the user may see, with their directory.
   * @param where conditions on the columns of the media, incl. `metadata` (e.g. `{metadata: {rating: 5}}`)
   * @param options `take` is at most 1000
   */
  find(where?: FindOptionsWhere<MediaEntity> | FindOptionsWhere<MediaEntity>[], options?: { skip?: number, take?: number }): Promise<MediaEntity[]>;

  /**
   * Saves the `metadata` of existing media (by `id`); never inserts, renames or moves a media.
   * Persons follow `metadata.faces`. The data is lost on the next reindexing of the folder or a DB rebuild.
   */
  save(media: MediaEntity | MediaEntity[]): Promise<void>;

  /**
   * Removes media (by `id`) from the DB, not from the disk: the next indexing adds them back.
   */
  delete(media: MediaEntity | MediaEntity[]): Promise<void>;
}

/**
 * Gallery data, with the projection of a session applied: only what the user may see by their allow and block lists and sharing.
 */
export interface IExtensionGallery {
  /**
   * A session that sees every media, directory, person and album: no allow or block lists, no sharing.
   * Its user is `system` (id 0) with the Admin role. For background work that no user started, e.g. a scheduled
   * job or an event handler that tags every new photo. Use the session of the request everywhere else.
   * DANGEROUS: never use it to answer a request or to send data to a client: it would show the user media they may not see.
   */
  systemSession(): ExtensionSession;

  /**
   * The session for the other methods here, from the one that an event handler gets
   * (e.g. the first input of `events.gallery.SearchManager.search`): it sees what the user of the event may see.
   */
  getSession(context: SessionContext): ExtensionSession;

  /**
   * The media at the path (relative to the media folder, e.g. `2024/trip/photo.jpg`).
   * Throws an {@link ExtensionError} 404 if it does not exist or the user may not see it.
   */
  getMedia(session: ExtensionSession, path: string): Promise<MediaEntity>;

  /**
   * The media at the paths, in the same order. At most 1000 paths (400 above).
   * Throws an {@link ExtensionError} 404 if one of them does not exist or the user may not see it.
   */
  getMediaList(session: ExtensionSession, paths: string[]): Promise<MediaEntity[]>;

  /**
   * The absolute path of the thumbnail of a photo or video, e.g. to analyse the photo without reading the full one.
   * The app generates it if it is missing (slow: a few at once at most) and keeps it in its temp folder: only read the file, don't change or move it.
   * It is a `.webp`, animated for a GIF. A thumbnail that exists is not generated again when the photo changes.
   * Throws an {@link ExtensionError} 404 if the media does not exist or the user may not see it, another error if it can't be rendered.
   * @param path the media, relative to the media folder, e.g. `2024/trip/photo.jpg`
   * @param minSize the shorter side in pixels you need: you get the smallest size of the app's thumbnail sizes
   * (Media.Photo.thumbnailSizes) that is not below it, or the biggest one. Default: the smallest size.
   */
  getThumbnail(session: ExtensionSession, path: string, minSize?: number): Promise<string>;

  /**
   * Finds, saves and deletes media, only those the user of the session may see. See {@link IExtensionMediaRepository}.
   */
  getMediaRepository(session: ExtensionSession): IExtensionMediaRepository;

  /**
   * The directory at the path (relative to the media folder, `''` or `'.'` for the root) with its media and
   * subdirectories, as the user sees it in the app. Reads the DB only: a directory that isn't indexed yet is not found.
   * Throws an {@link ExtensionError} 404 if it does not exist or the user may not see it.
   */
  getDirectory(session: ExtensionSession, path: string): Promise<ParentDirectoryDTO>;

  /**
   * The persons with a face the user may see, with their face count (`cache.count`) and sample face.
   * The faces of a media are in its `metadata.faces`.
   * Throws an {@link ExtensionError} 403 below the `Faces.readAccessMinRole` setting.
   */
  getPersons(session: ExtensionSession): Promise<PersonDTO[]>;

  /**
   * The albums the user may see, with their media count and cover. Empty if albums are disabled.
   * Throws an {@link ExtensionError} 403 below the `Album.readAccessMinRole` setting.
   */
  getAlbums(session: ExtensionSession): Promise<AlbumBaseDTO[]>;
}

type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';

type IdentifierStart = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j' | 'k' | 'l' | 'm' | 'n' | 'o' | 'p' | 'q' | 'r' | 's' | 't'
  | 'u' | 'v' | 'w' | 'x' | 'y' | 'z' | Uppercase<'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h' | 'i' | 'j' | 'k' | 'l' | 'm' | 'n' | 'o' | 'p' | 'q'
  | 'r' | 's' | 't' | 'u' | 'v' | 'w' | 'x' | 'y' | 'z'> | '_' | '$';

// true if a ':' or '*' in the path is not followed by a parameter name
type HasUnnamedParam<P extends string> =
  P extends `${string}${':' | '*'}${infer Rest}`
    ? Rest extends `${IdentifierStart}${string}` ? HasUnnamedParam<Rest> : true
    : false;

/**
 * A REST api path, relative to the extension base endpoint, in Express 5 (path-to-regexp 8) syntax:
 * `:name` for a param, `*name` for a wildcard (its param is the array of the path segments) and `{...}` for an optional part.
 * The Express 4 syntax is rejected: regex params (`:id(\\d+)`), `:id?`, unnamed wildcards (`*`) and the reserved `()[]?+!` characters.
 * See https://expressjs.com/en/guide/migrating-5.html#path-syntax
 * At runtime, a path that Express 5 can't parse is logged and not registered.
 */
export type ExtensionRoutePath<P extends string> =
  P extends `${string}${'(' | ')' | '[' | ']' | '?' | '+' | '!'}${string}`
    ? 'Express 4 path syntax is not supported (no regex params, no ?, +, !, [ or ]); use {...} for optional parts'
    : HasUnnamedParam<P> extends true
      ? 'Every : and * needs a parameter name (e.g. *path), see the Express 5 path syntax'
      : P;

/**
 * Checks every path of a route literal at compile time, see {@link ExtensionRoutePath}.
 */
export type ExtensionRoutePaths<P extends readonly string[]> = { readonly [K in keyof P]: ExtensionRoutePath<P[K]> };

// true if a '{' of the path is not closed
type HasOpenBrace<P extends string> =
  P extends `${string}{${infer Rest}`
    ? Rest extends `${string}}${infer After}` ? HasOpenBrace<After> : true
    : false;

type MediaPathError = 'A media route needs one *mediaPath wildcard (not in {...}, the media path) and no other wildcard, e.g. /rate/*mediaPath or /hls/*mediaPath/:file';

// the path has exactly one *mediaPath, outside of {...}, and no other wildcard
type CheckMediaPath<P extends string> =
  P extends `${infer Before}*mediaPath${infer After}`
    ? Before extends `${string}*${string}` ? MediaPathError
      : After extends `${string}*${string}` | `${IdentifierStart | Digit}${string}` ? MediaPathError
        : HasOpenBrace<Before> extends true ? MediaPathError : P
    : MediaPathError;

/**
 * The path of a media route (see {@link IExtensionRESTRoute.mediaJsonResponse} and {@link IExtensionRESTRoute.mediaRawResponse}): an {@link ExtensionRoutePath} with one
 * `*mediaPath` wildcard for the media path, e.g. `/rate/*mediaPath`. Other params may come before or after it, but no other
 * wildcard: `/thumb/:size/*mediaPath` or `/hls/*mediaPath/:file`. A param after it is one path segment.
 * At runtime, a path without it is logged and not registered.
 */
export type ExtensionMediaRoutePath<P extends string> =
  ExtensionRoutePath<P> extends P
    ? string extends P ? P : CheckMediaPath<P>
    : ExtensionRoutePath<P>;

/**
 * Checks every path of a media route literal at compile time, see {@link ExtensionMediaRoutePath}.
 */
export type ExtensionMediaRoutePaths<P extends readonly string[]> = { readonly [K in keyof P]: ExtensionMediaRoutePath<P[K]> };

/**
 * Every callback gets one object ({@link ExtensionRequest}); a callback that declares more than one parameter
 * (the positional arguments before 4.0) is logged and its route is not registered.
 * Errors: throw an {@link ExtensionError} to answer with its status and message (a 401 logs the user out in the app);
 * anything else is logged and answered with a generic 500.
 */
export interface IExtensionRESTRoute {
  /**
   * Calls the callback with the media of the `*mediaPath` of the url, if the user may see it (404 otherwise, also for a missing media).
   * E.g. `get.mediaJsonResponse(['/info/*mediaPath'], ...)` answers `GET /pgapi/extension/<extensionId>/info/2024/trip/photo.jpg`.
   * Sends a pigallery2 standard JSON object with the return value of the callback (`'ok'` if it returns nothing) or the error back to the client.
   * The other params of the path (e.g. `:file` of `/hls/*mediaPath/:file`) are single path segments: `''`, `.`, `..` and values
   * with `/`, `\` or a NUL are answered with 404. Still, never use a param as a file path without your own check.
   * Not on `RESTApi.use` (logged and not registered).
   * @param paths RESTapi paths, relative to the extension base endpoint, each with one `*mediaPath`, see {@link ExtensionMediaRoutePath}.
   * Before 4.0, the media path was `body.media`: a path without `*mediaPath` is logged and not registered.
   * @param minRole the lowest role that may call it. Required: a route without it is logged and not registered.
   * @param invalidateDirectory set to true if the callback changes the media or its directory other than through `repository`
   * (writes through `repository` invalidate on their own). Invalidation is resource-intensive.
   * @param cb function callback
   * @return newly added REST api path
   */
  mediaJsonResponse<const P extends readonly string[]>(paths: ExtensionMediaRoutePaths<P>, minRole: UserRoles, invalidateDirectory: boolean, cb: (req: ExtensionMediaRequest) => unknown): string;

  /**
   * Like {@link mediaJsonResponse}, but the callback answers itself through `res`: for streaming a file (a converted video,
   * HLS segments, a generated image), with `res.sendFile` for Range, ETag and Last-Modified support.
   * The callback must end the response. Before anything was sent, a thrown {@link ExtensionError} is answered with its status;
   * anything else thrown is logged, and the client gets a generic 500 or, once sending started, a cut connection.
   * The response is `private, no-cache` unless the callback sets its own `Cache-Control`.
   * Not on `RESTApi.use` (logged and not registered).
   * DANGEROUS: only the media itself is checked. A file you serve besides it (e.g. from a param) is your own check:
   * keep it inside your folder with `extension.paths.resolveInside(folder, file)`.
   * @param paths RESTapi paths, relative to the extension base endpoint, each with one `*mediaPath`, see {@link ExtensionMediaRoutePath}
   * @param minRole the lowest role that may call it. Required: a route without it is logged and not registered.
   * @param cb function callback
   * @return newly added REST api path
   */
  mediaRawResponse<const P extends readonly string[]>(paths: ExtensionMediaRoutePaths<P>, minRole: UserRoles, cb: (req: ExtensionMediaRawRequest) => void | Promise<void>): string;

  /**
   * Sends a pigallery2 standard JSON object with the return value of the callback or the error back to the client.
   * @param paths RESTapi paths, relative to the extension base endpoint, see {@link ExtensionRoutePath}
   * @param minRole the lowest role that may call it.
   * DANGEROUS: `null` makes the route public (no login, no user, no session).
   * @param cb function callback
   * @return newly added REST api path
   */
  jsonResponse<const P extends readonly string[]>(paths: ExtensionRoutePaths<P>, minRole: UserRoles, cb: (req: ExtensionRequest) => unknown): string;

  jsonResponse<const P extends readonly string[]>(paths: ExtensionRoutePaths<P>, minRole: null, cb: (req: ExtensionPublicRequest) => unknown): string;

  /**
   * Exposes a standard expressjs (Express 5) middleware.
   * DANGEROUS: no projection or media access checks, only the role check. Use it only for data that every user with
   * `minRole` may see, or check the access yourself (e.g. with `extension.gallery`).
   * @param paths RESTapi paths, relative to the extension base endpoint, see {@link ExtensionRoutePath}
   * @param minRole the lowest role that may call it. DANGEROUS: `null` makes the route public.
   * @param mw expressjs middleware. `req.body` is `undefined` if the request has no JSON body.
   * @return newly added REST api path
   */
  rawMiddleware<const P extends readonly string[]>(paths: ExtensionRoutePaths<P>, minRole: UserRoles | null, mw: (req: Request, res: Response, next: NextFunction) => void | Promise<void>): string;
}

/**
 * Your own routes, under `/pgapi/extension/<extensionId>/`, by HTTP method.
 * E.g. `RESTApi.get.jsonResponse(['/stats'], UserRoles.User, ({session}) => ...)` answers `GET /pgapi/extension/<extensionId>/stats`.
 * Don't write these urls yourself: use {@link IExtensionRESTApi.url} here and `context.api` in client code.
 * The id is your folder name, so the urls change with it.
 */
export interface IExtensionRESTApi {
  /** Every method, like Express's `router.use` (it also matches longer paths). No media routes: they need a method. */
  use: Omit<IExtensionRESTRoute, 'mediaJsonResponse' | 'mediaRawResponse'>;
  /** Routes for `GET`: reading data. */
  get: IExtensionRESTRoute;
  /** Routes for `POST`: changing or creating something. */
  post: IExtensionRESTRoute;
  /** Routes for `PUT`. */
  put: IExtensionRESTRoute;
  /** Routes for `DELETE`. */
  delete: IExtensionRESTRoute;

  /**
   * The url of one of your routes, e.g. for a link in a message or a callback url for another service:
   * `url('/stats')` is `<publicUrl>/pgapi/extension/<extensionId>/stats`, with the app's url base and your id encoded.
   * Without the app's public url setting (Server.publicUrl) it is relative to the host (`/pgapi/extension/...`).
   * Build it when you need it: it changes if the admin renames your folder or changes these settings.
   * @param path a path of your routes, with its params filled in (encode them yourself)
   */
  url(path: string): string;
}

export interface IExtensionDB {
  /**
   * Returns with a typeorm SQL connection.
   * DANGEROUS: reads and writes every table, with no projection checks. For the media of the gallery, use
   * `extension.gallery`; this is meant for the extension's own tables (see {@link setExtensionTables}).
   */
  getSQLConnection(): Promise<DataSource>;

  /**
   * Adds your own tables: TypeORM entity classes (`@Entity()`). The app creates them if they are missing.
   * They survive reindexing, but not a DB rebuild after an app upgrade. Keep them portable between SQLite and MySQL.
   * Tables that no extension uses any more are dropped on start (`Extensions.cleanUpUnusedTables`).
   * @param tables the entity classes, e.g. `[NoteEntity]`
   */
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  setExtensionTables(tables: Function[]): Promise<void>;

  /**
   * The entity classes of every table, also the app's own, e.g. for a foreign key from your table to a built-in one.
   * DANGEROUS: the app's internal tables, with no projection checks; they change between versions and are
   * dropped on a DB rebuild.
   */
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  _getAllTables(): Function[];
}

export interface IExtensionConfig<C> {
  /**
   * The current settings of the extension, an instance of the class that `config.js` set with `setConfigTemplate`.
   * Read it when you need a value: the admin may change it at any time.
   */
  getConfig(): C;
}

export interface IExtensionMessengers {
  /**
   * Adds a messenger: a way to send photos that the admin can pick, e.g. in the *Top pick* job.
   * A name that the app or another extension already uses (e.g. `Email`) is logged and skipped;
   * adding one of your own names again replaces it.
   * @param name name of the messenger, also its id
   * @param config the settings the admin fills in for it (e.g. a chat id); `sendMedia` gets their values
   * @param callbacks `sendMedia` sends the photos, with their thumbnail paths
   */
  addMessenger<C extends Record<string, unknown> = Record<string, unknown>>(name: string, config: DynamicConfig[], callbacks: {
    sendMedia: (config: C, media: MediaDTOWithThPath[]) => Promise<void>
  }): void;
}

/**
 * A job that goes through the photos and videos of the gallery, see {@link IExtensionJobs.addMediaJob}.
 * `C`: the settings of the job, by the `id` of its `config`.
 */
export interface IExtensionMediaJob<C extends Record<string, unknown> = Record<string, unknown>> {
  /**
   * The name of the job, for the admin and in the saved schedules: keep it between versions. Unique in the app.
   */
  name: string;
  /**
   * What the job does, for the admin.
   */
  description?: string;
  /**
   * Only photos or only videos. Default: both.
   */
  media?: 'photo' | 'video';
  /**
   * The settings the admin fills in for a schedule of the job; `filter` and `process` get their values.
   */
  config?: DynamicConfig[];
  /**
   * Gets the next media (up to 1000, `Jobs.mediaProcessingBatchSize`) and returns those that need work, e.g. after one lookup in your own data.
   * The others count as skipped. An error ends the job as failed. Without it, every media goes to `process`.
   */
  filter?: (batch: MediaEntity[], config: C) => MediaEntity[] | Promise<MediaEntity[]>;
  /**
   * Works on one media; the next one starts when it is done. An error is logged, and the job goes on with the next media.
   * Await all your work here: then the progress is right and the admin can stop the job.
   */
  process: (media: MediaEntity, config: C) => void | Promise<void>;
}

export interface IExtensionJobs {
  /**
   * Adds a job that goes through all indexed photos and videos (of all users), e.g. to do the missing ones of your own work.
   * It shows on the *Jobs* page of the settings, with its progress: the admin starts and stops it there, or adds a schedule (e.g. after *Indexing*).
   * It does not run on its own. The media come from the DB, with their folder and metadata, but without persons; ordered by their `id`.
   * A name that is already used is logged and skipped, like an invalid job.
   * On clean up the app stops the job before it calls your `cleanUp`, and waits for the current media (10 seconds at most).
   */
  addMediaJob<C extends Record<string, unknown> = Record<string, unknown>>(job: IExtensionMediaJob<C>): void;
}

export interface IExtensionObject<C = void> {
  /**
   * The id of the extension: its folder name. It is its key in the settings and the first segment of its urls
   * (`/pgapi/extension/<extensionId>/`, encoded). Unique, and it only changes if the admin renames the folder.
   */
  extensionId: string,

  /**
   * The name of the extension: `name` of its package.json, or its folder name. Two extensions may have the same name.
   */
  extensionName: string,

  /**
   * The version of the extension API the app offers. It is the app version (e.g. `4.1.0` or `4.1.0-edge`):
   * the extension API is versioned with the app, and `engines.pigallery2` of the package.json is checked against it.
   * Use it for features newer than the lowest version of that range, e.g. `semver.gte(extension.apiVersion, '4.1.0-0')`.
   * Don't send it to the browser: only admins may learn the app version (it tells which known bugs a server has).
   */
  apiVersion: string,

  /**
   * The app's internals, for what the other APIs can't do.
   * DANGEROUS: no projection or media access checks, and they change between versions without notice, see {@link IExtensionApp}.
   * Undo what you change through it in `cleanUp`.
   */
  _app: IExtensionApp;

  /**
   * Media of the gallery, as the user of a request may see them.
   */
  gallery: IExtensionGallery;

  /**
   * The settings of the extension, as `config.js` declares them (see {@link IServerExtensionConfig}).
   */
  config: IExtensionConfig<C>;

  /**
   * Your own DB tables, and the DB connection.
   */
  db: IExtensionDB;

  /**
   * The app's folders (`ImageFolder`, `TempFolder`, `ExtensionFolder`, ...) and path helpers:
   * `resolveInside(folder, file)` keeps a path from a request inside a folder.
   */
  paths: ProjectPathClass;
  /**
   * The app's log (`error`, `warn`, `info`, `debug`, `verbose`, `silly`); the lines are tagged with the extension.
   */
  Logger: ILogger;
  /**
   * Hooks into the app's own steps: indexing, metadata, thumbnails, video conversion, covers, caches. See {@link IExtensionEvents}.
   */
  events: IExtensionEvents;
  /**
   * Your own urls, under `/pgapi/extension/<extensionId>/`. See {@link IExtensionRESTApi}.
   */
  RESTApi: IExtensionRESTApi;

  /**
   * New ways to send photos from the app (like the built-in email), e.g. for the *Top pick* job.
   */
  messengers: IExtensionMessengers;

  /**
   * Your own jobs, which the admin can start and schedule on the settings page.
   */
  jobs: IExtensionJobs;

  /**
   * What the extension adds to the app's pages: buttons on the photos and in the gallery navbar, and its own code and files for the browser.
   */
  ui: IUIExtension<C>;
}

export interface IUIExtension<_C> {
  /**
   * Adds a button to the UI. By its `target`:
   * - `'media'`: about one photo or video, on the media tiles of the grid, in the lightbox's top bar, in its info panel, see `UIActionPlacements`.
   * - `'gallery'`: about the folder or search that is open, in the gallery navbar (the bar above the folders and photos, next to the zip download),
   *   see `UIGalleryActionPlacements`. Its popup element gets what the page lists: media, sub-folders and other files.
   *
   * With `action.handler`, a click (after the form popup, if it has `action.form`) runs the handler on the server,
   * on a route that the app generates (one for all placements). Without `action`, the button is only an indicator (not clickable).
   * `when` only hides the button: the server checks the role and that the user may see the media or the folder, the handler the rest.
   * An invalid action is logged and skipped; an unknown placement is logged and dropped.
   */
  addAction<D = UIFormData>(action: UIAction<D>): void;

  /**
   * Shows your element in a fixed place of the app, see `UISectionPlacements`: e.g. on the gallery page, above the folders,
   * in the lightbox's info panel after one of its rows, in the lightbox under the caption, or on the tiles of the grid.
   * A section is either in the gallery or about one media (the info panel, the lightbox and/or the tiles), not both: add two for both.
   * The element is what {@link addClientElement} returned; its default export implements `UIGallerySectionElement` in the gallery,
   * `UIMediaSectionElement` in the lightbox, its info panel and on the tiles, `UIMediaContentElement` in the place of the media
   * (`lightboxContent`, `mediaTileContent`: it shows the photo or video itself, always or after the browser failed, see `UIMediaContentPlacement`).
   * The app creates it when its page shows and `when` matches: `onInit` gets its `root`, then `onChange` the data to show,
   * again on every change (e.g. another folder, or the next photo). It removes the element when it doesn't show anymore.
   * On the tiles every tile on and near the screen has its own instance, see `UIMediaTileSectionPlacement`: keep that element light.
   * A failing element (it can't be loaded, or its `onInit` or `onChange` throws) is logged and leaves its place empty.
   * An invalid section is logged and skipped; an unknown placement is logged and dropped.
   */
  addSection(section: UISection): void;

  /**
   * Adds a page of your own to the app, at `/ext/<extension folder>/<page id>`: the navbar stays, your element gets the area below it.
   * The element is what {@link addClientElement} returned; its default export implements `UIPageElement`.
   * The app creates it when the page opens: `onInit` gets its `root`, then `onChange` the params of the url, again on every change of them.
   * It removes the element when the user leaves the page. A failing element shows an error on the page.
   * With `navLink`, the page gets a tab at the end of the navbar the first time the app loads it. From then on the tab is the admin's:
   * they can rename or remove it in the settings, and a removed tab doesn't come back.
   * Call it in `init`: a page added later opens by its url, but gets its tab only if it is there at the end of `init`.
   * An invalid page is logged and skipped.
   */
  addPage(page: UIPage): void;

  /**
   * Runs a JavaScript ES module of the extension in the browser, on every page: code without its own UI, like an Angular service.
   * Its default export is a class that implements `ExtensionModule`: the app loads it when the app starts
   * (after the login, never on the login page), creates it and calls its `onInit(context)` once. Keep it small.
   * Only the declared files are served, and only to logged-in users with at least `minRole`; nothing else of the extension folder.
   * An invalid module (e.g. not a .js or .mjs file inside the extension folder) is logged and skipped.
   * @param relativePath - path of the file inside the extension folder, with '/' separators, e.g. 'client/start.js'
   * @param options - minRole: the lowest role that gets the module. Default: `User`, so sharing links don't get it.
   */
  addClientModule(relativePath: string, options?: { minRole?: UserRoles }): void;

  /**
   * Serves a JavaScript ES module of the extension that shows something, like an Angular component: e.g. an action's popup.
   * Its default export is a class that implements `ExtensionElement`. The app loads it the first time it is needed
   * (e.g. the first click on the action) and creates a new instance for every use; a module that nothing uses never loads.
   * Served like {@link addClientModule}: only to logged-in users with at least `minRole`. An invalid file is logged and skipped.
   * @param relativePath - path of the file inside the extension folder, with '/' separators, e.g. 'client/popup.js'
   * @param options - minRole: the lowest role that gets the element. Default: `User`, so sharing links don't get it.
   * @returns the element, e.g. for `action.element`
   */
  addClientElement(relativePath: string, options?: { minRole?: UserRoles }): ClientElementRef;

  /**
   * Serves the files of a folder of the extension to the browser, next to the client modules: e.g. CSS, images,
   * code-split chunks of a module, or a library's ES module build inside `node_modules` (e.g. 'node_modules/some-lib/dist').
   * The URLs mirror the extension folder, so a module reaches them with relative URLs:
   * `import './chunk.js'` or `new URL('./assets/logo.png', import.meta.url)`.
   * Only files inside the folder are served (no dotfiles), and only to logged-in users with at least `minRole`.
   * The extension folder itself and `node_modules` as a whole can't be declared. An invalid folder is logged and skipped.
   * @param relativePath - path of the folder inside the extension folder, with '/' separators, e.g. 'client/assets'
   * @param options - minRole: the lowest role that gets the files. Default: `User`, so sharing links don't get them.
   */
  addClientAssets(relativePath: string, options?: { minRole?: UserRoles }): void;
}

/**
 * A section of an extension, see {@link IUIExtension.addSection}.
 * Example:
 * ```ts
 * const about = extension.ui.addClientElement('client/about.mjs');
 * extension.ui.addSection({
 *   id: 'about',
 *   element: about,
 *   placements: {gallery: {views: ['root']}} // at the top of the start page
 * });
 * // in the lightbox's info panel, right after the camera row, only for photos;
 * // its own section: the gallery gives other data than the info panel
 * extension.ui.addSection({
 *   id: 'lens-info',
 *   element: extension.ui.addClientElement('client/lens-info.mjs'),
 *   placements: {infoPanel: {after: 'camera'}},
 *   when: {media: 'photo'}
 * });
 * // in the lightbox, under the caption
 * extension.ui.addSection({
 *   id: 'taken',
 *   element: extension.ui.addClientElement('client/taken.mjs'),
 *   placements: {lightbox: {position: 'caption'}}
 * });
 * // in the place of a video that the browser can't play: the element streams it (and calls `registerPlayer`)
 * extension.ui.addSection({
 *   id: 'stream',
 *   element: extension.ui.addClientElement('client/stream-player.mjs'),
 *   placements: {lightboxContent: {on: 'error'}},
 *   when: {media: 'video', fileExtensions: ['mkv', 'avi']}
 * });
 * ```
 */
export interface UISection extends UISectionBase {
  /**
   * The element: what {@link IUIExtension.addClientElement} returned. Users who see the section must reach the element's `minRole`.
   */
  element: ClientElementRef;
}

/**
 * A page of an extension, see {@link IUIExtension.addPage}.
 * Example:
 * ```ts
 * extension.ui.addPage({
 *   id: 'timeline',
 *   element: extension.ui.addClientElement('client/timeline.mjs'),
 *   navLink: {name: {en: 'Timeline', de: 'Zeitleiste'}}
 * });
 * ```
 */
export interface UIPage extends UIPageBase {
  /**
   * The element: what {@link IUIExtension.addClientElement} returned. Users who see the page must reach the element's `minRole`.
   */
  element: ClientElementRef;
}

/**
 * A client element, as {@link IUIExtension.addClientElement} returns it, e.g. for `action.element` or the `element` of a section or a page.
 */
export interface ClientElementRef {
  /** Relative to the extension folder. */
  readonly path: string;
}

export interface IExtensionConfigInit<C> {
  /**
   * Sets the class of the extension's settings: a typeconfig `@SubConfigClass` with `@ConfigProperty` fields.
   * The admin page shows them under the extension; `extension.config.getConfig()` returns their values.
   * @param template the class, e.g. `MyConfig`
   */
  setConfigTemplate(template: new() => C): void;
}

/**
 * What `server.js` exports (CommonJS, loaded with `require()`).
 */
export interface IServerExtension<C> {

  /**
   * Optional. Called when the extension is reloaded, switched off or deleted, when the app restarts its services,
   * and after a failing `init` (so be ready for a half-done `init`).
   * Stop here what the extension started itself: timers, child processes, watchers, changes through `_app`.
   * The app removes everything registered through `extension` (actions, routes, events, messengers) after it.
   */
  cleanUp?: (extension: IExtensionObject<C>) => Promise<void>;

  /**
   * Required. Called once when the extension loads: at app start, and when it is installed, switched on or reloaded.
   * Register everything here through `extension`. If it throws, the app logs it and calls `cleanUp`.
   * @param extension the extension's access to the app
   */
  init(extension: IExtensionObject<C>): Promise<void>;
}


/**
 * What `config.js` exports, if the extension has settings. It is loaded before the extension's npm packages are installed,
 * so it may only import packages of the app (e.g. `typeconfig`).
 */
export interface IServerExtensionConfig<C> {

  /**
   * May be called at any time, also before `init`: only call `setConfigTemplate` here.
   * @param extension where to set the class of the settings
   */
  initConfig(extension: IExtensionConfigInit<C>): void;

}

/**
 * What the handler of a media action gets, once per media.
 */
export interface MediaActionArgs<D = UIFormData> {
  /** The media, already checked against what the user may see (projection: allow and block lists, sharing). */
  media: MediaEntity;
  /** What the form popup sent (`{}` without a form). Check it: it comes from the browser. */
  data: D;
  /** Who clicked. */
  user: UserDTO;
  /** Pass it to `extension.gallery`: it only returns what this user may see. */
  session: ExtensionSession;
  /** Writes through it only touch media the user may see, see {@link IExtensionMediaRepository}. */
  repository: IExtensionMediaRepository;
}

/**
 * What the handler of a gallery action gets, once per click. One of `directory` and `searchQuery` is set.
 */
export interface GalleryActionArgs<D = UIFormData> {
  /**
   * The folder that was open, relative to the media folder with '/' separators (`''` on the start page); null on a search.
   * Already checked: the user may open it. Load it with `extension.gallery.getDirectory(session, directory)`.
   */
  directory: string | null;
  /**
   * The search that was open; null on a folder. It comes from the browser: only search with `session`,
   * so the result has only what the user may see.
   */
  searchQuery: SearchQueryDTO | null;
  /** What the form popup sent (`{}` without a form). Check it: it comes from the browser. */
  data: D;
  /** Who clicked. */
  user: UserDTO;
  /** Pass it to `extension.gallery`: it only returns what this user may see. */
  session: ExtensionSession;
  /** Writes through it only touch media the user may see, see {@link IExtensionMediaRepository}. */
  repository: IExtensionMediaRepository;
}

/**
 * A button of an extension, see {@link IUIExtension.addAction}: a media action or a gallery action, by its `target`.
 */
export type UIAction<D = UIFormData> = UIMediaAction<D> | UIGalleryAction<D>;

/**
 * A button about one photo or video (`target: 'media'`), see {@link IUIExtension.addAction}.
 * Example:
 * ```ts
 * extension.ui.addAction({
 *   id: 'favorite',
 *   label: 'Add to favorites',
 *   svgIcon: {viewBox: '0 0 512 512', items: '<path d="…"/>'},
 *   target: 'media',
 *   placements: {mediaTile: {}, lightbox: {}}, // on the tiles on hover, and in the lightbox's top bar (its menu on a phone)
 *   when: {media: 'photo', metadata: [{field: 'keywords', comparator: '!contains', value: 'favorite'}]},
 *   action: {
 *     after: 'reloadContent',
 *     handler: async ({media, repository}) => {
 *       media.metadata.keywords = [...(media.metadata.keywords ?? []), 'favorite'];
 *       await repository.save(media);
 *     }
 *   }
 * });
 * ```
 */
export interface UIMediaAction<D = UIFormData> extends UIMediaActionBase {
  /**
   * What a click does: the built-in form popup (or none), or your own element as the popup. Never both.
   * Without it, the button is only an indicator.
   */
  action?: UIFormActionRun<D> | UIElementActionRun<D>;
}

/**
 * A button about the folder or search that is open (`target: 'gallery'`), see {@link IUIExtension.addAction}.
 * Example, a button that indexes the open folder again:
 * ```ts
 * extension.ui.addAction({
 *   id: 'reindex',
 *   label: 'Index this folder again',
 *   svgIcon: {viewBox: '0 0 512 512', items: '<path d="…"/>'},
 *   target: 'gallery',
 *   placements: {galleryNavbar: {views: ['root', 'folder']}},
 *   when: {minRole: UserRoles.Admin},
 *   action: {
 *     after: 'reloadContent',
 *     handler: async ({directory}) => {
 *       await extension._app.objectManagers.IndexingManager.indexDirectory(directory!, true); // DANGEROUS: internal API
 *     }
 *   }
 * });
 * ```
 */
export interface UIGalleryAction<D = UIFormData> extends UIGalleryActionBase {
  /**
   * What a click does: the built-in form popup (or none), or your own element as the popup. Never both.
   * Without it, the button is only an indicator.
   */
  action?: UIGalleryFormActionRun<D> | UIGalleryElementActionRun<D>;
}

/**
 * What a click of an action does, the same for both kinds of popup.
 */
interface UIActionRunBase<D> {
  /** What the app does after the handler succeeded. Default: 'none'. */
  after?: UIActionAfter;
  /**
   * Refresh the cached data of the folders of the media after the handler (also if it failed halfway).
   * Default: true. Set it to false if the gallery doesn't change: invalidation is resource-intensive.
   * Writes through `repository` invalidate their folders anyway.
   */
  invalidateDirectory?: boolean;
  /**
   * Runs on the server once per media, one after the other; the first error stops it.
   * Throw an {@link ExtensionError} to show its message in the popup. The default `when.minRole` is `User`.
   */
  handler: (args: MediaActionArgs<D>) => unknown;
}

/**
 * A click runs the handler after the built-in form popup, or straight away without `form`.
 */
export interface UIFormActionRun<D = UIFormData> extends UIActionRunBase<D> {
  /** A form popup that collects `data` first. */
  form?: UIFormDTO;
  /** Not with `form`: see {@link UIElementActionRun}. */
  element?: never;
}

/**
 * A click shows your element as the popup; what it submits arrives as `data`.
 */
export interface UIElementActionRun<D = unknown> extends UIActionRunBase<D> {
  /**
   * The element: what {@link IUIExtension.addClientElement} returned. Its default export is an
   * `ExtensionElement<UIActionElementEnvironment<D>>`. Users who see the action must reach the element's `minRole`.
   */
  element: ClientElementRef;
  /** Not with `element`: see {@link UIFormActionRun}. */
  form?: never;
}

/**
 * What a click of a gallery action does, the same for both kinds of popup.
 */
interface UIGalleryActionRunBase<D> {
  /** What the app does after the handler succeeded. Default: 'none'. */
  after?: UIActionAfter;
  /** Only for media actions: writes through `repository` invalidate their folders; for anything else, see `ObjectManagers.onDataChange`. */
  invalidateDirectory?: never;
  /**
   * Runs on the server once per click. Throw an {@link ExtensionError} to show its message in the popup.
   * The default `when.minRole` is `User`.
   */
  handler: (args: GalleryActionArgs<D>) => unknown;
}

/**
 * A click of a gallery action runs the handler after the built-in form popup, or straight away without `form`.
 */
export interface UIGalleryFormActionRun<D = UIFormData> extends UIGalleryActionRunBase<D> {
  /** A form popup that collects `data` first; only your own fields: the metadata `fields` are about one media. */
  form?: Omit<UIFormDTO, 'fields'>;
  /** Not with `form`: see {@link UIGalleryElementActionRun}. */
  element?: never;
}

/**
 * A click of a gallery action shows your element as the popup; what it submits arrives as `data`.
 */
export interface UIGalleryElementActionRun<D = unknown> extends UIGalleryActionRunBase<D> {
  /**
   * The element: what {@link IUIExtension.addClientElement} returned. Its default export is an
   * `ExtensionElement<UIGalleryActionElementEnvironment<D>>`. Users who see the action must reach the element's `minRole`.
   */
  element: ClientElementRef;
  /** Not with `element`: see {@link UIGalleryFormActionRun}. */
  form?: never;
}
