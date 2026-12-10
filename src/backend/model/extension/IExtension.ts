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
import {CoverPhotoDTOWithID} from '../database/CoverManager';
import {DirectoryPathDTO, ParentDirectoryDTO} from '../../../common/entities/DirectoryDTO';
import {PersonDTO} from '../../../common/entities/PersonDTO';
import {AlbumBaseDTO} from '../../../common/entities/album/AlbumBaseDTO';
import {DirectoryScanSettings} from '../fileaccess/DiskManager';
import {SessionContext} from '../SessionContext';
import {UIActionAfter, UIActionBase, UIFormData, UIFormDTO} from '../../../common/entities/extension/IClientUIConfig';
import {MediaEntity} from '../database/enitites/MediaEntity';
import {VideoConverterInput} from '../fileaccess/VideoConverterWorker';
import {ProjectedDirectoryCacheEntity} from '../database/enitites/ProjectedDirectoryCacheEntity';


export type IExtensionBeforeEventHandler<I extends unknown[], O> = (input: I, event: { stopPropagation: boolean }) => Promise<I | O>;
/**
 * input: is the original input: this is output of all before handler. This value was also piped to app's function
 * output: is the output of the app's function or the previous after handler
 */
export type IExtensionAfterEventHandler<I extends unknown[], O> = (data: { input: I, output: O }) => Promise<O>;


export interface IExtensionEvent<I extends unknown[], O> {
  before: (handler: IExtensionBeforeEventHandler<I, O>) => void;
  after: (handler: IExtensionAfterEventHandler<I, O>) => void;
}

/**
 * All main event callbacks in the app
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
     * Events for Directory and Album covers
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
    ProjectedCacheManager: {
      /**
       * Invalidates directory covers and caches for a given directory and every parent
       */
      invalidateDirectoryCache: IExtensionEvent<[DirectoryPathDTO], void>;
      /**
       * Returns the projected directory cache for a given directory
       * ProjectedDirectoryCacheEntity contains information, like the number of photos, videos, etc..
       */
      getCacheForDirectory: IExtensionEvent<[connection: DataSource, session: SessionContext, dir: {
        id: number,
        name: string,
        path: string
      }], ProjectedDirectoryCacheEntity>;
    },
    VideoConverter: {
      /**
       * Converts videos with ffmpeg
       */
      convert: IExtensionEvent<[VideoConverterInput], void>
    },
    ImageRenderer: {
      /**
       * Renders a thumbnail or photo
       */
      render: IExtensionEvent<[MediaRendererInput | SvgRendererInput], void>
    },
    /**
     * Reads exif, iptc, etc.. metadata for photos/videos
     */
    MetadataLoader: {
      // input: file path
      loadVideoMetadata: IExtensionEvent<[string], VideoMetadata>,
      // input: file path
      loadPhotoMetadata: IExtensionEvent<[string], PhotoMetadata>
    },
    /**
     * Scans the storage for a given directory and returns the list of child directories,
     * photos, videos and metafiles
     */
    DiskManager: {
      excludeDir: IExtensionEvent<[{
        name: string,
        parentDirRelativeName: string,
        parentDirAbsoluteName: string
      }], boolean>,
      scanDirectory: IExtensionEvent<[
        string,
        DirectoryScanSettings], ParentDirectoryDTO>
    }
  };
}

/**
 * DANGEROUS: the internals of the app, with no projection or media access checks.
 * The managers return everything, also what the user of a request may not see. Prefer the other APIs of {@link IExtensionObject}.
 */
export interface IExtensionApp {
  expressApp: express.Express;
  objectManagers: ObjectManagers;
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
  user: UserDTO;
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
   * The media at the path (relative to the media folder, e.g. `2024/trip/photo.jpg`).
   * Throws an {@link ExtensionError} 404 if it does not exist or the user may not see it.
   */
  getMedia(session: ExtensionSession, path: string): Promise<MediaEntity>;

  /**
   * The media at the paths, in the same order. At most 1000 paths (400 above).
   * Throws an {@link ExtensionError} 404 if one of them does not exist or the user may not see it.
   */
  getMediaList(session: ExtensionSession, paths: string[]): Promise<MediaEntity[]>;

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

export interface IExtensionRESTApi {
  /** Every method, like Express's `router.use` (it also matches longer paths). No media routes: they need a method. */
  use: Omit<IExtensionRESTRoute, 'mediaJsonResponse' | 'mediaRawResponse'>;
  get: IExtensionRESTRoute;
  post: IExtensionRESTRoute;
  put: IExtensionRESTRoute;
  delete: IExtensionRESTRoute;
}

export interface IExtensionDB {
  /**
   * Returns with a typeorm SQL connection.
   * DANGEROUS: reads and writes every table, with no projection checks. For the media of the gallery, use
   * `extension.gallery`; this is meant for the extension's own tables (see {@link setExtensionTables}).
   */
  getSQLConnection(): Promise<DataSource>;

  /**
   * Adds SQL tables to typeorm
   * @param tables
   */
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  setExtensionTables(tables: Function[]): Promise<void>;

  /**
   * Exposes all tables. You can use this if you van to have a foreign key to a built-in table.
   * DANGEROUS: the app's internal tables, with no projection checks; they change between versions and are
   * dropped on a DB rebuild.
   */
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  _getAllTables(): Function[];
}

export interface IExtensionConfig<C> {
  getConfig(): C;
}

export interface IExtensionMessengers {
  /**
   * Adds a new messenger that the user can select e.g.: for sending top pick photos
   * @param name Name of the messenger (also used as id)
   * @param config config metadata for this messenger
   * @param callbacks messenger logic
   */
  addMessenger<C extends Record<string, unknown> = Record<string, unknown>>(name: string, config: DynamicConfig[], callbacks: {
    sendMedia: (config: C, media: MediaDTOWithThPath[]) => Promise<void>
  }): void;
}

export interface IExtensionObject<C = void> {
  /**
   * ID of the extension that is internally used. By default, the name and ID matches if there is no collision.
   */
  extensionId: string,

  /**
   * Name of the extension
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
   * Inner functionality of the app.
   * DANGEROUS: no projection or media access checks, see {@link IExtensionApp}.
   * If you want to go deeper than the standard exposed APIs, you can try doing so here.
   */
  _app: IExtensionApp;

  /**
   * Media of the gallery, as the user of a request may see them.
   */
  gallery: IExtensionGallery;

  /**
   * Create extension related configuration
   */
  config: IExtensionConfig<C>;

  /**
   * Create new SQL tables and access SQL connection
   */
  db: IExtensionDB;

  /**
   * Paths to the main components of the app.
   */
  paths: ProjectPathClass;
  /**
   * Logger of the app
   */
  Logger: ILogger;
  /**
   * Main app events. Use this change indexing, cover or serving gallery
   */
  events: IExtensionEvents;
  /**
   * Use this to define REST calls related to the extension
   */
  RESTApi: IExtensionRESTApi;

  /**
   * Object to manipulate messengers.
   * Messengers are used to send messages (like emails) from the app.
   * One type of message is a list of selected photos.
   */
  messengers: IExtensionMessengers;

  /**
   * Use this to add UI changes to the app.
   * This is the place to add new buttons, change the UI, etc..
   */
  ui: IUIExtension<C>;
}

export interface IUIExtension<_C> {
  /**
   * Adds a button to the UI, e.g. on the media tiles of the grid.
   * With `action.handler`, a click (after the form popup, if it has `action.form`) runs the handler on the server,
   * on a route that the app generates. Without `action`, the button is only an indicator (not clickable).
   * An invalid action is logged and skipped.
   */
  addAction<D = UIFormData>(action: UIAction<D>): void;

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
 * A client element, as {@link IUIExtension.addClientElement} returns it, e.g. for `action.element`.
 */
export interface ClientElementRef {
  /** Relative to the extension folder. */
  readonly path: string;
}

export interface IExtensionConfigInit<C> {
  /**
   * Sets the config tempalte class
   * @param template
   */
  setConfigTemplate(template: new() => C): void;
}

/**
 * Extension interface. All extension is expected to implement and export these methods.
 * This is the content of the server.js file
 */
export interface IServerExtension<C> {

  cleanUp?: (extension: IExtensionObject<C>) => Promise<void>;

  /**
   * Extension init function. Extension should at minimum expose this function.
   * @param extension
   */
  init(extension: IExtensionObject<C>): Promise<void>;
}


/**
 * Extension config interface. All extensions can implement and export these methods.
 * This is the content of the config.js file.
 */
export interface IServerExtensionConfig<C> {

  /**
   * This function can be called any time. It should only set the config template class
   * @param extension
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
  user: UserDTO;
  session: ExtensionSession;
  /** Writes through it only touch media the user may see, see {@link IExtensionMediaRepository}. */
  repository: IExtensionMediaRepository;
}

/**
 * A button of an extension, see {@link IUIExtension.addAction}.
 * Example:
 * ```ts
 * extension.ui.addAction({
 *   id: 'favorite',
 *   label: 'Add to favorites',
 *   svgIcon: {viewBox: '0 0 512 512', items: '<path d="…"/>'},
 *   target: 'media',
 *   placements: ['mediaTile'],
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
export interface UIAction<D = UIFormData> extends UIActionBase {
  /**
   * What a click does: the built-in form popup (or none), or your own element as the popup. Never both.
   * Without it, the button is only an indicator.
   */
  action?: UIFormActionRun<D> | UIElementActionRun<D>;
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
