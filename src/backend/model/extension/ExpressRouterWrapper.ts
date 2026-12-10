import * as express from 'express';
import * as path from 'node:path';
import {NextFunction, Request, Response} from 'express';
import {UserRoles} from '../../../common/entities/UserDTO';
import {AuthenticationMWs} from '../../middlewares/user/AuthenticationMWs';
import {RenderingMWs} from '../../middlewares/RenderingMWs';
import {
  ExtensionMediaRawRequest,
  ExtensionMediaRequest,
  ExtensionMediaRoutePaths,
  ExtensionPublicRequest,
  ExtensionRequest,
  ExtensionRoutePaths,
  ExtensionSession,
  IExtensionRESTApi,
  IExtensionRESTRoute,
  MediaActionArgs
} from './IExtension';
import {ILogger} from '../../Logger';
import {ExtensionManager} from './ExtensionManager';
import {Utils} from '../../../common/Utils';
import {RequestSession} from '../../middlewares/RequestSession';
import {RequestParams} from '../../middlewares/RequestParams';
import {ExtensionSessions} from './ExtensionSessions';
import {ExtensionGallery, ExtensionMediaRepository} from './ExtensionGallery';
import {UIActionRequestBody} from '../../../common/entities/extension/IClientUIConfig';
import {MediaEntity} from '../database/enitites/MediaEntity';
import {ExtensionError} from '../../../common/entities/extension/ExtensionError';
import {ErrorCodes, ErrorDTO} from '../../../common/entities/Error';
import {Message} from '../../../common/entities/Message';
import {ProjectPath} from '../../ProjectPath';

// the wildcard param of the media path in the media routes (see ExtensionMediaRoutePath)
const MEDIA_PATH_PARAM = 'mediaPath';

export class ExpressRouterWrapper implements IExtensionRESTApi {

  constructor(private readonly router: express.Router,
              private readonly name: string,
              private readonly extLogger: ILogger) {
  }

  get use(): IExtensionRESTApi['use'] {
    return new ExpressRouteWrapper(this.router, this.name, 'use', this.extLogger);
  }

  get get() {
    return new ExpressRouteWrapper(this.router, this.name, 'get', this.extLogger);
  }

  get put() {
    return new ExpressRouteWrapper(this.router, this.name, 'put', this.extLogger);
  }

  get post() {
    return new ExpressRouteWrapper(this.router, this.name, 'post', this.extLogger);
  }

  get delete() {
    return new ExpressRouteWrapper(this.router, this.name, 'delete', this.extLogger);
  }

}

export class ExpressRouteWrapper implements IExtensionRESTRoute {

  constructor(private readonly router: express.Router,
              private readonly name: string,
              private readonly func: 'get' | 'use' | 'put' | 'post' | 'delete',
              private readonly extLogger: ILogger) {
  }

  public mediaJsonResponse<const P extends readonly string[]>(paths: ExtensionMediaRoutePaths<P>, minRole: UserRoles, invalidateDirectory: boolean, cb: (req: ExtensionMediaRequest) => unknown): string {
    if (!this.isObjectCallback(paths, cb) || !this.isMediaRoute(paths, minRole)) {
      return this.apiPath(paths);
    }
    return this.register(paths,
      ...this.getAuthMWs(minRole),
      ExpressRouteWrapper.checkSegmentParams,
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          const request = this.mediaRequest(req);
          const media = await ExpressRouteWrapper.loadMedia(req, request.session);
          const repository = new ExtensionMediaRepository(RequestSession.getContext(req), true);
          let result: unknown;
          try {
            result = await cb({...request, media, repository});
          } finally {
            // writes through the repository invalidate their directories, the flag adds the media's own
            await repository.invalidateChanged(...(invalidateDirectory ? [media.directory] : []));
          }
          req.resultPipe = result === undefined ? 'ok' : result;
          next();
        } catch (e) {
          this.handleError(e, paths, res, next);
        }
      },
      RenderingMWs.renderResult
    );
  }

  public mediaRawResponse<const P extends readonly string[]>(paths: ExtensionMediaRoutePaths<P>, minRole: UserRoles, cb: (req: ExtensionMediaRawRequest) => void | Promise<void>): string {
    if (!this.isObjectCallback(paths, cb) || !this.isMediaRoute(paths, minRole)) {
      return this.apiPath(paths);
    }
    return this.register(paths,
      ...this.getAuthMWs(minRole),
      ExpressRouteWrapper.checkSegmentParams,
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          const request = this.mediaRequest(req);
          const media = await ExpressRouteWrapper.loadMedia(req, request.session);
          // from the DB, still checked: the file path must not leave the media folder
          const fullPath = ProjectPath.resolveInImageFolder(path.join(media.directory.path, media.directory.name, media.name));
          if (!fullPath) {
            throw new ExtensionError(404, 'Media not found');
          }
          // res.sendFile keeps it (it would set a public one), and the callback may set its own
          res.setHeader('Cache-Control', RenderingMWs.CACHE_CONTROL.revalidate);
          await cb({...request, media, fullPath, req, res});
        } catch (e) {
          if (res.headersSent) {
            // too late for an error response: cut the connection, so the client doesn't take a partial file as complete
            this.extLogger.error(`Error in ${this.func} ${this.apiPath(paths)} after the response started:`, e);
            res.destroy();
            return;
          }
          res.removeHeader('Cache-Control');
          this.handleError(e, paths, res, next);
        }
      }
    );
  }

  /**
   * The route of a UI action (see UIExtension.addAction): loads the media of `body.items` that the user may see
   * and calls the handler once per media, one after the other.
   * Not part of the extension API.
   */
  public actionResponse(actionId: string, minRole: UserRoles, invalidateDirectory: boolean, handler: (args: MediaActionArgs<unknown>) => unknown): string {
    const paths = ['/ui/action/' + actionId];
    return this.register(paths,
      ...this.getAuthMWs(minRole),
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          const body = (req.body ?? {}) as Partial<UIActionRequestBody>;
          const items = body.items;
          if (!Array.isArray(items) || items.length === 0 || items.some(i => typeof i !== 'string')) {
            throw new ExtensionError(400, 'items must be a non-empty list of media paths');
          }
          const context = RequestSession.getContext(req);
          const session = ExtensionSessions.wrap(context);
          const mediaList = await new ExtensionGallery().getMediaList(session, items);
          const repository = new ExtensionMediaRepository(context, true);
          const done: MediaEntity[] = [];
          try {
            for (const media of mediaList) {
              done.push(media);
              await handler({media, data: body.data ?? {}, user: context.user, session, repository});
            }
          } finally {
            // once per folder: writes through the repository, and the folders of the handled media if asked
            await repository.invalidateChanged(...(invalidateDirectory ? done.map(m => m.directory) : []));
          }
          req.resultPipe = 'ok';
          next();
        } catch (e) {
          this.handleError(e, paths, res, next);
        }
      },
      RenderingMWs.renderResult
    );
  }

  /**
   * The route of the client files of an extension (see UIExtension.addClientModule, addClientElement and addClientAssets): serves a file only if `getFile`
   * returns it for the requested path and the user's role. Anything else is a 404, also a file the role may not load.
   * Not part of the extension API.
   * @param root - the extension folder
   * @param getFile - the declared module, or the file inside a declared assets folder (relative to root), of the requested path; or undefined
   */
  public clientFileResponse(root: string, getFile: (relativePath: string, role: UserRoles) => string | undefined): string {
    const paths = ['/ui/files/*path'];
    return this.register(paths,
      ...this.getAuthMWs(UserRoles.LimitedGuest),
      (req: Request, res: Response) => {
        // the segments of the wildcard, already decoded
        const segments = req.params['path'] as unknown as string[];
        // a module is served by its declared name; a file of an assets folder only as a plain path inside it, and `root` keeps it in the extension folder
        const file = Array.isArray(segments) ? getFile(segments.join('/'), RequestSession.getContext(req).user.role) : undefined;
        if (!file) {
          res.sendStatus(404);
          return;
        }
        // ETag and Last-Modified, so the browser revalidates instead of downloading the file again
        res.sendFile(file, {root, dotfiles: 'deny'}, (err) => {
          if (err && !res.headersSent) {
            res.sendStatus(404);
          }
        });
      });
  }

  public jsonResponse<const P extends readonly string[]>(paths: ExtensionRoutePaths<P>, minRole: UserRoles, cb: (req: ExtensionRequest) => unknown): string;
  public jsonResponse<const P extends readonly string[]>(paths: ExtensionRoutePaths<P>, minRole: null, cb: (req: ExtensionPublicRequest) => unknown): string;
  public jsonResponse<const P extends readonly string[]>(paths: ExtensionRoutePaths<P>, minRole: UserRoles | null, cb: ((req: ExtensionRequest) => unknown) | ((req: ExtensionPublicRequest) => unknown)): string {
    if (!this.isObjectCallback(paths, cb)) {
      return this.apiPath(paths);
    }
    return this.register(paths,
      ...this.getAuthMWs(minRole),
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          req.resultPipe = await (cb as (req: ExtensionRequest | ExtensionPublicRequest) => unknown)(this.request(req, !!minRole));
          next();
        } catch (e) {
          this.handleError(e, paths, res, next);
        }
      },
      RenderingMWs.renderResult
    );
  }

  /**
   * The media of the `*mediaPath` wildcard: its segments, decoded and joined with '/'. A path outside the media folder,
   * a missing and a hidden media are the same 404 (ExtensionError), so paths can't be probed.
   */
  private static loadMedia(req: Request, session: ExtensionSession): Promise<MediaEntity> {
    return new ExtensionGallery().getMedia(session, RequestParams.getRequired(req, MEDIA_PATH_PARAM));
  }

  /**
   * The params besides the media path are single path segments: Express decodes them, so `..%2F` would reach the callback as `../`.
   * Answered like a missing media.
   */
  private static checkSegmentParams(req: Request, res: Response, next: NextFunction): void {
    for (const [name, value] of Object.entries(req.params)) {
      if (name === MEDIA_PATH_PARAM || value === undefined) { // an optional param that is not in the url
        continue;
      }
      if (!Utils.isPlainPathSegment(value)) {
        res.sendStatus(404);
        return;
      }
    }
    next();
  }

  /**
   * A media route needs a method, a role and the media path in the url; old ones (`body.media` before 4.0) are logged and skipped.
   */
  private isMediaRoute(paths: readonly string[], minRole: UserRoles | null): boolean {
    if (this.func === 'use') {
      this.skip(paths, 'a media route needs a method (get, post, put or delete), not use');
      return false;
    }
    // fail closed: without a role there is no session, so no projection to check the media against
    if (!minRole) {
      this.skip(paths, 'a media route needs a minRole');
      return false;
    }
    const invalid = paths.find(p => !ExpressRouteWrapper.hasOneMediaPath(p));
    if (invalid !== undefined) {
      this.skip(paths, `${invalid} needs one *mediaPath wildcard (not in {...}) and no other wildcard, e.g. /rate/*mediaPath. ` +
        'Since extension API 4.0 the media path is in the url instead of body.media');
      return false;
    }
    return true;
  }

  private static hasOneMediaPath(p: unknown): boolean {
    if (typeof p !== 'string') {
      return false;
    }
    const at = p.search(/\*mediaPath(?![\w$])/);
    if (at === -1 || p.indexOf('*') !== at || p.lastIndexOf('*') !== at) {
      return false;
    }
    // not inside an optional part
    const before = p.substring(0, at);
    return before.split('{').length === before.split('}').length;
  }

  public rawMiddleware<const P extends readonly string[]>(paths: ExtensionRoutePaths<P>, minRole: UserRoles | null, mw: (req: Request, res: Response, next: NextFunction) => void | Promise<void>): string {
    return this.register(paths,
      ...this.getAuthMWs(minRole),
      mw);
  }

  /**
   * The object the callbacks get. A public route has no session (and no user).
   */
  private request(req: Request, authenticated: boolean): ExtensionRequest {
    const {[MEDIA_PATH_PARAM]: _mediaPath, ...params} = req.params;
    const context = authenticated ? RequestSession.getContext(req) : undefined;
    return {
      params,
      query: req.query,
      body: req.body ?? {},
      user: context?.user,
      session: context ? ExtensionSessions.wrap(context) : undefined
    } as ExtensionRequest;
  }

  /**
   * The request of a media route: checkSegmentParams already let only single path segments through, so every param is a string.
   */
  private mediaRequest(req: Request): ExtensionRequest & { params: Record<string, string> } {
    const request = this.request(req, true);
    return {...request, params: request.params as Record<string, string>};
  }

  /**
   * An ExtensionError is sent with its status and message; anything else is logged and answered with a generic 500,
   * so no internals reach the client.
   */
  private handleError(e: unknown, paths: readonly string[], res: Response, next: NextFunction): void {
    if (ExtensionError.is(e)) {
      const status = e.status >= 400 && e.status < 600 ? e.status : 500;
      // GENERAL_ERROR: a 403 of an extension must not log the user out (the app does that for NOT_AUTHORISED)
      res.status(status).json(new Message<null>(new ErrorDTO(ErrorCodes.GENERAL_ERROR, e.message), null));
      return;
    }
    this.extLogger.error(`Error in ${this.func} ${this.apiPath(paths)}:`, e);
    next(new ErrorDTO(ErrorCodes.GENERAL_ERROR, `[${this.name}] Error during processing`));
  }

  /**
   * Callbacks get one object since 4.0. One that declares more parameters expects the old positional arguments:
   * it would get the object as `params` and undefined for the rest, so its route is not registered.
   */
  private isObjectCallback(paths: readonly string[], cb: unknown): boolean {
    if (typeof cb !== 'function') {
      this.skip(paths, 'the callback is not a function');
      return false;
    }
    if (cb.length > 1) {
      this.skip(paths, `the callback takes ${cb.length} parameters. REST callbacks get one object ` +
        '({params, query, body, user, session}) instead of positional arguments since extension API 4.0');
      return false;
    }
    return true;
  }

  private skip(paths: readonly string[], reason: string): string {
    const p = this.apiPath(paths);
    this.extLogger.error(`Skipping ${this.func} ${p}: ${reason}`);
    return p;
  }

  private fullPaths(paths: readonly string[]): string[] {
    return paths.map(p => (Utils.concatUrls('/' + this.name + '/' + p)));
  }

  private apiPath(paths: readonly string[]): string {
    return ExtensionManager.EXTENSION_API_PATH + this.fullPaths(paths).join(',');
  }

  /**
   * Registers the route on the extension's router.
   * A route that can't be registered (usually an old extension with an Express 4 path) is logged and skipped:
   * the app keeps running, and nothing of the route is reachable (Express 5 throws before adding it to the router).
   */
  private register(paths: readonly string[], ...handlers: express.RequestHandler[]): string {
    const fullPaths = this.fullPaths(paths);
    const p = this.apiPath(paths);
    try {
      this.router[this.func](fullPaths, ...handlers);
    } catch (e) {
      // usually a path in the Express 4 syntax
      this.extLogger.error(`Skipping ${this.func} ${p}: the route could not be registered (${(e as Error).message}). ` +
        'Paths use the Express 5 syntax, see https://expressjs.com/en/guide/migrating-5.html#path-syntax');
      return p;
    }
    this.extLogger.silly(`Listening on ${this.func} ${p}`);
    return p;
  }

  private getAuthMWs(minRole: UserRoles | null): express.RequestHandler[] {
    return minRole ? [AuthenticationMWs.authenticate,
      AuthenticationMWs.authorise(minRole)] : [];
  }
}
