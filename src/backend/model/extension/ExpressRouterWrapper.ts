import * as express from 'express';
import {NextFunction, Request, Response} from 'express';
import {UserRoles} from '../../../common/entities/UserDTO';
import {AuthenticationMWs} from '../../middlewares/user/AuthenticationMWs';
import {RenderingMWs} from '../../middlewares/RenderingMWs';
import {
  ExtensionMediaRequest,
  ExtensionPublicRequest,
  ExtensionRequest,
  ExtensionRoutePaths,
  IExtensionRESTApi,
  IExtensionRESTRoute,
  IMediaRequestBody,
  MediaActionArgs
} from './IExtension';
import {ILogger} from '../../Logger';
import {ExtensionManager} from './ExtensionManager';
import {Utils} from '../../../common/Utils';
import {RequestSession} from '../../middlewares/RequestSession';
import {RequestParams} from '../../middlewares/RequestParams';
import {ObjectManagers} from '../ObjectManagers';
import {ExtensionSessions} from './ExtensionSessions';
import {ExtensionGallery, ExtensionMediaRepository} from './ExtensionGallery';
import {UIActionRequestBody} from '../../../common/entities/extension/IClientUIConfig';
import {MediaEntity} from '../database/enitites/MediaEntity';
import {ExtensionError} from '../../../common/entities/extension/ExtensionError';
import {ErrorCodes, ErrorDTO} from '../../../common/entities/Error';
import {Message} from '../../../common/entities/Message';

// the param the media routes read the media path into (from body.media)
const MEDIA_PATH_PARAM = 'mediaPath';

export class ExpressRouterWrapper implements IExtensionRESTApi {

  constructor(private readonly router: express.Router,
              private readonly name: string,
              private readonly extLogger: ILogger) {
  }

  get use() {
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

  public mediaJsonResponse<const P extends readonly string[]>(paths: ExtensionRoutePaths<P>, minRole: UserRoles, invalidateDirectory: boolean, cb: (req: ExtensionMediaRequest) => unknown): string {
    if (!this.isObjectCallback(paths, cb)) {
      return this.apiPath(paths);
    }
    // fail closed: without a role there is no session, so no projection to check the media against
    if (!minRole) {
      return this.skip(paths, 'a media route needs a minRole');
    }
    return this.register(paths,
      ...this.getAuthMWs(minRole),
      (req: Request, res: Response, next: NextFunction) => {
        const mediaPath = (req.body as Partial<IMediaRequestBody> | undefined)?.media;
        req.params[MEDIA_PATH_PARAM] = typeof mediaPath === 'string' ? mediaPath : '';
        next();
      },
      AuthenticationMWs.normalizePathParam(MEDIA_PATH_PARAM),
      AuthenticationMWs.authoriseMedia(MEDIA_PATH_PARAM),
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          const context = RequestSession.getContext(req);
          const media = await ObjectManagers.getInstance().GalleryManager.getMedia(context, RequestParams.getRequired(req, MEDIA_PATH_PARAM));
          if (!media) {
            res.sendStatus(404); // same as a hidden media (authoriseMedia), so it can't be used to probe paths
            return;
          }
          const repository = new ExtensionMediaRepository(context, true);
          try {
            await cb({...this.request(req, true), body: (req.body ?? {}) as IMediaRequestBody, media, repository});
          } finally {
            // writes through the repository invalidate their directories, the flag adds the media's own
            await repository.invalidateChanged(...(invalidateDirectory ? [media.directory] : []));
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
