import {NextFunction, Request, Response} from 'express';
import {ErrorCodes, ErrorDTO} from '../../../common/entities/Error';
import {ObjectManagers} from '../../model/ObjectManagers';

export class ExtensionMWs {
  /**
   * Passes the request to the routes of the extension that the first segment of the url names (its folder name).
   * While the app restarts its services, no extension is loaded, so the request falls through (404).
   */
  public static handleExtensionRequest(req: Request, res: Response, next: NextFunction): void {
    if (!ObjectManagers.isReady()) {
      return next();
    }
    ObjectManagers.getInstance().ExtensionManager.handleRequest(req, res, next);
  }

  /**
   * The UI contributions of the extensions that the user of the request may see (none without a session).
   */
  public static getUIConfig(
    req: Request,
    res: Response,
    next: NextFunction
  ): void {
    req.resultPipe = ObjectManagers.getInstance().ExtensionManager.getUIExtensionConfigs(req.session?.context);
    return next();
  }

  public static async getExtensionList(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      req.resultPipe = await ObjectManagers.getInstance().ExtensionManager.installer.getExtensionList();
      return next();
    } catch (err) {
      if (err instanceof Error) {
        return next(
          new ErrorDTO(
            ErrorCodes.JOB_ERROR,
            'Job error: ' + err.toString(),
            err
          )
        );
      }
      return next(
        new ErrorDTO(
          ErrorCodes.JOB_ERROR,
          'Job error: ' + JSON.stringify(err, null, '  '),
          err
        )
      );
    }
  }

  public static async installExtension(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      // Extract the extension ID from the request body
      const extensionId = (req.body as { id?: string } | undefined)?.id;

      if (!extensionId) {
        return next(
          new ErrorDTO(
            ErrorCodes.INPUT_ERROR,
            'Extension ID is required'
          )
        );
      }

      // tells if the extension is installed but not loaded, because it doesn't support the app version
      req.resultPipe = await ObjectManagers.getInstance().ExtensionManager.installExtension(extensionId);
      return next();
    } catch (err) {
      if (err instanceof Error) {
        return next(
          new ErrorDTO(
            ErrorCodes.JOB_ERROR,
            'Extension installation error: ' + err.toString(),
            err
          )
        );
      }
      return next(
        new ErrorDTO(
          ErrorCodes.JOB_ERROR,
          'Extension installation error: ' + JSON.stringify(err, null, '  '),
          err
        )
      );
    }
  }

  public static async reloadExtension(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      // Extract the config key (folder name) from the request body
      // Note: The request parameter is called 'path' for backwards compatibility,
      // but it represents the config key used in Config.Extensions.extensions
      const configKey = (req.body as { path?: string } | undefined)?.path;

      if (!configKey) {
        return next(
          new ErrorDTO(
            ErrorCodes.INPUT_ERROR,
            'Extension config key is required'
          )
        );
      }

      // Call cleanUp and init on the ExtensionManager
      await ObjectManagers.getInstance().ExtensionManager.reloadExtension(configKey);

      // Set the result to an empty object (success)
      req.resultPipe = { success: true };
      return next();
    } catch (err) {
      if (err instanceof Error) {
        return next(
          new ErrorDTO(
            ErrorCodes.JOB_ERROR,
            'Extension reload error: ' + err.toString(),
            err
          )
        );
      }
      return next(
        new ErrorDTO(
          ErrorCodes.JOB_ERROR,
          'Extension reload error: ' + JSON.stringify(err, null, '  '),
          err
        )
      );
    }
  }

  public static async deleteExtension(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      // Extract the config key (folder name) from the request body
      // Note: The request parameter is called 'path' for backwards compatibility,
      // but it represents the config key used in Config.Extensions.extensions
      const configKey = (req.body as { path?: string } | undefined)?.path;

      if (!configKey) {
        return next(
          new ErrorDTO(
            ErrorCodes.INPUT_ERROR,
            'Extension config key is required'
          )
        );
      }

      // Call deleteExtension on the ExtensionManager to cleanup and remove folder
      await ObjectManagers.getInstance().ExtensionManager.deleteExtension(configKey);

      // Set the result to an empty object (success)
      req.resultPipe = { success: true };
      return next();
    } catch (err) {
      if (err instanceof Error) {
        return next(
          new ErrorDTO(
            ErrorCodes.JOB_ERROR,
            'Extension deletion error: ' + err.toString(),
            err
          )
        );
      }
      return next(
        new ErrorDTO(
          ErrorCodes.JOB_ERROR,
          'Extension deletion error: ' + JSON.stringify(err, null, '  '),
          err
        )
      );
    }
  }
}
