import * as express from 'express';
import {NextFunction, Response} from 'express';
import {UserRoles} from '../../../../common/entities/UserDTO';
import {AuthenticationMWs} from '../../../middlewares/user/AuthenticationMWs';
import {ILogger} from '../../../Logger';
import {Utils} from '../../../../common/Utils';
import {ExtensionError} from '../../../../common/entities/extension/ExtensionError';
import {ErrorCodes, ErrorDTO} from '../../../../common/entities/Error';
import {Message} from '../../../../common/entities/Message';
import {extensionApiPath} from '../ExtensionApiPath';

export type ExtensionRouteMethod = 'get' | 'use' | 'put' | 'post' | 'delete';

/**
 * Registers routes on the router of one extension (its urls are `<apiPath>/extension/<name>/...`):
 * what the REST API of the extensions (ExpressRouterWrapper) and the UI routes (UIRoutes) share.
 * Not part of the extension API.
 */
export class ExtensionRouteRegistrar {

  constructor(private readonly router: express.Router,
              public readonly name: string,
              public readonly logger: ILogger) {
  }

  /**
   * Registers the route on the extension's router.
   * A route that can't be registered (usually an old extension with an Express 4 path) is logged and skipped:
   * the app keeps running, and nothing of the route is reachable (Express 5 throws before adding it to the router).
   * @returns the full path, for the logs and the extension
   */
  public register(method: ExtensionRouteMethod, paths: readonly string[], ...handlers: express.RequestHandler[]): string {
    const routePaths = this.routePaths(paths);
    const p = this.apiPath(paths);
    try {
      this.router[method](routePaths, ...handlers);
    } catch (e) {
      // usually a path in the Express 4 syntax
      this.logger.error(`Skipping ${method} ${p}: the route could not be registered (${(e as Error).message}). ` +
        'Paths use the Express 5 syntax, see https://expressjs.com/en/guide/migrating-5.html#path-syntax');
      return p;
    }
    this.logger.silly(`Listening on ${method} ${p}`);
    return p;
  }

  /**
   * The paths of the routes under the extension's urls, e.g. '/pgapi/extension/my-ext/stats': for the logs and the extension.
   */
  public apiPath(paths: readonly string[]): string {
    return extensionApiPath(this.name, this.routePaths(paths).join(','));
  }

  /**
   * The middlewares that let only users with the role through. None for a public route (no role).
   */
  public authMWs(minRole: UserRoles | null): express.RequestHandler[] {
    return minRole ? [AuthenticationMWs.authenticate,
      AuthenticationMWs.authorise(minRole)] : [];
  }

  /**
   * An ExtensionError is sent with its status and message; anything else is logged and answered with a generic 500,
   * so no internals reach the client.
   */
  public handleError(e: unknown, method: ExtensionRouteMethod, paths: readonly string[], res: Response, next: NextFunction): void {
    if (ExtensionError.is(e)) {
      const status = e.status >= 400 && e.status < 600 ? e.status : 500;
      // GENERAL_ERROR: a 403 of an extension must not log the user out (the app does that for NOT_AUTHORISED)
      res.status(status).json(new Message<null>(new ErrorDTO(ErrorCodes.GENERAL_ERROR, e.message), null));
      return;
    }
    this.logger.error(`Error in ${method} ${this.apiPath(paths)}:`, e);
    next(new ErrorDTO(ErrorCodes.GENERAL_ERROR, `[${this.name}] Error during processing`));
  }

  /**
   * The paths as the extension's router gets them: without the extension id, which the dispatcher of
   * ExtensionManager matches, so the id never goes through Express' path syntax.
   */
  private routePaths(paths: readonly string[]): string[] {
    return paths.map(p => Utils.concatUrls('/' + p) || '/');
  }
}
