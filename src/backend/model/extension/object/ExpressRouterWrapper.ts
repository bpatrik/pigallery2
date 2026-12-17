import * as express from 'express';
import * as path from 'node:path';
import {NextFunction, Request, Response} from 'express';
import {UserRoles} from '../../../../common/entities/UserDTO';
import {RenderingMWs} from '../../../middlewares/RenderingMWs';
import {
  ExtensionMediaRawRequest,
  ExtensionMediaRequest,
  ExtensionMediaRoutePaths,
  ExtensionPublicRequest,
  ExtensionRequest,
  ExtensionRoutePaths,
  ExtensionSession,
  IExtensionRESTApi,
  IExtensionRESTRoute
} from '../IExtension';
import {ILogger} from '../../../Logger';
import {Utils} from '../../../../common/Utils';
import {RequestSession} from '../../../middlewares/RequestSession';
import {RequestParams} from '../../../middlewares/RequestParams';
import {ExtensionSessions} from './ExtensionSessions';
import {ExtensionGallery, ExtensionMediaRepository} from './ExtensionGallery';
import {MediaEntity} from '../../database/enitites/MediaEntity';
import {ExtensionError} from '../../../../common/entities/extension/ExtensionError';
import {ProjectPath} from '../../../ProjectPath';
import {ExtensionRouteMethod, ExtensionRouteRegistrar} from './ExtensionRouteRegistrar';
import {Config} from '../../../../common/config/private/Config';
import {ExtensionActionUtils} from '../../../../common/ExtensionActionUtils';

// the wildcard param of the media path in the media routes (see ExtensionMediaRoutePath)
const MEDIA_PATH_PARAM = 'mediaPath';

/**
 * The REST API of one extension (extension.RESTApi): its routes go on the extension's own router.
 */
export class ExpressRouterWrapper implements IExtensionRESTApi {
  private readonly registrar: ExtensionRouteRegistrar;

  constructor(router: express.Router, name: string, extLogger: ILogger) {
    this.registrar = new ExtensionRouteRegistrar(router, name, extLogger);
  }

  get use(): IExtensionRESTApi['use'] {
    return new ExpressRouteWrapper(this.registrar, 'use');
  }

  get get() {
    return new ExpressRouteWrapper(this.registrar, 'get');
  }

  get put() {
    return new ExpressRouteWrapper(this.registrar, 'put');
  }

  get post() {
    return new ExpressRouteWrapper(this.registrar, 'post');
  }

  get delete() {
    return new ExpressRouteWrapper(this.registrar, 'delete');
  }

  public url(path: string): string {
    if (typeof path !== 'string') {
      throw new Error('The path of RESTApi.url() must be a string');
    }
    return Config.Server.getPublicUrl(Config.Server.apiPath, ExtensionActionUtils.extensionPath(this.registrar.name), path);
  }

}

export class ExpressRouteWrapper implements IExtensionRESTRoute {

  constructor(private readonly registrar: ExtensionRouteRegistrar,
              private readonly func: ExtensionRouteMethod) {
  }

  public mediaJsonResponse<const P extends readonly string[]>(paths: ExtensionMediaRoutePaths<P>, minRole: UserRoles, invalidateDirectory: boolean, cb: (req: ExtensionMediaRequest) => unknown): string {
    if (!this.isObjectCallback(paths, cb) || !this.isMediaRoute(paths, minRole)) {
      return this.registrar.apiPath(paths);
    }
    return this.registrar.register(this.func, paths,
      ...this.registrar.authMWs(minRole),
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
          this.registrar.handleError(e, this.func, paths, res, next);
        }
      },
      RenderingMWs.renderResult
    );
  }

  public mediaRawResponse<const P extends readonly string[]>(paths: ExtensionMediaRoutePaths<P>, minRole: UserRoles, cb: (req: ExtensionMediaRawRequest) => void | Promise<void>): string {
    if (!this.isObjectCallback(paths, cb) || !this.isMediaRoute(paths, minRole)) {
      return this.registrar.apiPath(paths);
    }
    return this.registrar.register(this.func, paths,
      ...this.registrar.authMWs(minRole),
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
            this.registrar.logger.error(`Error in ${this.func} ${this.registrar.apiPath(paths)} after the response started:`, e);
            res.destroy();
            return;
          }
          res.removeHeader('Cache-Control');
          this.registrar.handleError(e, this.func, paths, res, next);
        }
      }
    );
  }

  public jsonResponse<const P extends readonly string[]>(paths: ExtensionRoutePaths<P>, minRole: UserRoles, cb: (req: ExtensionRequest) => unknown): string;
  public jsonResponse<const P extends readonly string[]>(paths: ExtensionRoutePaths<P>, minRole: null, cb: (req: ExtensionPublicRequest) => unknown): string;
  public jsonResponse<const P extends readonly string[]>(paths: ExtensionRoutePaths<P>, minRole: UserRoles | null, cb: ((req: ExtensionRequest) => unknown) | ((req: ExtensionPublicRequest) => unknown)): string {
    if (!this.isObjectCallback(paths, cb)) {
      return this.registrar.apiPath(paths);
    }
    return this.registrar.register(this.func, paths,
      ...this.registrar.authMWs(minRole),
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          req.resultPipe = await (cb as (req: ExtensionRequest | ExtensionPublicRequest) => unknown)(this.request(req, !!minRole));
          next();
        } catch (e) {
          this.registrar.handleError(e, this.func, paths, res, next);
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
    return this.registrar.register(this.func, paths,
      ...this.registrar.authMWs(minRole),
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
    const p = this.registrar.apiPath(paths);
    this.registrar.logger.error(`Skipping ${this.func} ${p}: ${reason}`);
    return p;
  }
}
