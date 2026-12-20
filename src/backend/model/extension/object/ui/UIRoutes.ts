import * as express from 'express';
import {NextFunction, Request, Response} from 'express';
import {UserRoles} from '../../../../../common/entities/UserDTO';
import {RenderingMWs} from '../../../../middlewares/RenderingMWs';
import {GalleryActionArgs, MediaActionArgs} from '../../IExtension';
import {ILogger} from '../../../../Logger';
import {RequestSession} from '../../../../middlewares/RequestSession';
import {ExtensionSessions} from '../ExtensionSessions';
import {ExtensionGallery, ExtensionMediaRepository} from '../ExtensionGallery';
import {UIActionRequestBody, UIGalleryActionRequestBody} from '../../../../../common/entities/extension/IClientUIConfig';
import {ProjectPath} from '../../../../ProjectPath';
import {DirectoryAccessTypes} from '../../../DirectoryAccess';
import {MediaEntity} from '../../../database/enitites/MediaEntity';
import {ExtensionError} from '../../../../../common/entities/extension/ExtensionError';
import {ExtensionRouteRegistrar} from '../ExtensionRouteRegistrar';

/**
 * The routes the app adds for the UI of an extension (see UIExtension): its actions and its client files.
 * They go on the extension's `uiRouter`, before its own routes, so the extension can't shadow them.
 * Not part of the extension API.
 */
export class UIRoutes {
  private readonly registrar: ExtensionRouteRegistrar;

  constructor(router: express.Router, extensionId: string, logger: ILogger) {
    this.registrar = new ExtensionRouteRegistrar(router, extensionId, logger);
  }

  /**
   * The route of a media action (see UIExtension.addAction with `target: 'media'`): loads the media of `body.items` that the user may see
   * and calls the handler once per media, one after the other.
   */
  public mediaAction(actionId: string, minRole: UserRoles, invalidateDirectory: boolean, handler: (args: MediaActionArgs<unknown>) => unknown): string {
    const paths = ['/ui/action/' + actionId];
    return this.registrar.register('post', paths,
      ...this.registrar.authMWs(minRole),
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
          this.registrar.handleError(e, 'post', paths, res, next);
        }
      },
      RenderingMWs.renderResult
    );
  }

  /**
   * The route of a gallery action (see UIExtension.addAction with `target: 'gallery'`): calls the handler once,
   * with the folder (if the user may open it) or the search of `body`.
   */
  public galleryAction(actionId: string, minRole: UserRoles, handler: (args: GalleryActionArgs<unknown>) => unknown): string {
    const paths = ['/ui/action/' + actionId];
    return this.registrar.register('post', paths,
      ...this.registrar.authMWs(minRole),
      async (req: Request, res: Response, next: NextFunction) => {
        try {
          const body = (req.body ?? {}) as Partial<UIGalleryActionRequestBody>;
          const isDirectory = typeof body.directory === 'string';
          const isSearch = !!body.searchQuery && typeof body.searchQuery === 'object' && typeof body.searchQuery.type === 'number';
          if (isDirectory === isSearch) {
            throw new ExtensionError(400, 'the body must have either a directory (string) or a searchQuery');
          }
          const context = RequestSession.getContext(req);
          if (isDirectory) {
            const dirPath = ProjectPath.normalizeRequestPath(body.directory);
            // outside the media folder and not available look the same, so paths can't be probed
            if (dirPath === null || await context.directoryAccess.getAccess(dirPath) === DirectoryAccessTypes.none) {
              throw new ExtensionError(404, 'Directory not found: ' + body.directory);
            }
          }
          const repository = new ExtensionMediaRepository(context, true);
          try {
            await handler({
              directory: isDirectory ? body.directory! : null,
              searchQuery: isSearch ? body.searchQuery! : null,
              data: body.data ?? {},
              user: context.user,
              session: ExtensionSessions.wrap(context),
              repository
            });
          } finally {
            await repository.invalidateChanged();
          }
          req.resultPipe = 'ok';
          next();
        } catch (e) {
          this.registrar.handleError(e, 'post', paths, res, next);
        }
      },
      RenderingMWs.renderResult
    );
  }

  /**
   * The route of the client files of an extension (see UIExtension.addClientModule, addClientElement and addClientAssets): serves a file only if `getFile`
   * returns it for the requested path and the user's role. Anything else is a 404, also a file the role may not load.
   * @param root - the extension folder
   * @param getFile - the declared module, or the file inside a declared assets folder (relative to root), of the requested path; or undefined
   */
  public clientFiles(root: string, getFile: (relativePath: string, role: UserRoles) => string | undefined): string {
    const paths = ['/ui/files/*path'];
    return this.registrar.register('get', paths,
      ...this.registrar.authMWs(UserRoles.LimitedGuest),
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
}
