import {Express} from 'express';
import { ServerTimingMWs } from '../../middlewares/ServerTimingMWs';
import { AuthenticationMWs } from '../../middlewares/user/AuthenticationMWs';
import {Config} from '../../../common/config/private/Config';
import {RenderingMWs} from '../../middlewares/RenderingMWs';
import {UserRoles} from '../../../common/entities/UserDTO';
import {ExtensionMWs} from '../../middlewares/admin/ExtensionMWs';
import {EXTENSION_API_PATH} from '../../model/extension/ExtensionApiPath';

/**
 * The routes of the extensions: their own routes under EXTENSION_API_PATH, and the app's routes for them
 * (ui config, admin), which stay out of EXTENSION_API_PATH so any folder name can be an extension id.
 */
export class ExtensionRouter {
  public static route(app: Express): void {
    this.addUIConfig(app);
    this.addExtensionList(app);
    this.addExtensionInstall(app);
    this.addExtensionReload(app);
    this.addExtensionDelete(app);
    this.addExtensionRoutes(app);
  }

  // the extensions' own routes; each checks the session and role itself (minRole)
  private static addExtensionRoutes(app: Express): void {
    app.use(
      EXTENSION_API_PATH,
      ExtensionMWs.handleExtensionRequest
    );
  }

  // also for guests and the login page: it is filtered by the role of the session
  private static addUIConfig(app: Express): void {
    app.get(
      [Config.Server.apiPath + '/extensions/ui-config'],
      AuthenticationMWs.tryAuthenticate,
      ServerTimingMWs.addServerTiming,
      ExtensionMWs.getUIConfig,
      RenderingMWs.renderResult
    );
  }

  private static addExtensionList(app: Express): void {
    app.get(
      [Config.Server.apiPath + '/admin/extensions/list'],
      AuthenticationMWs.authenticate,
      AuthenticationMWs.authorise(UserRoles.Admin),
      ServerTimingMWs.addServerTiming,
      ExtensionMWs.getExtensionList,
      RenderingMWs.renderResult
    );
  }

  private static addExtensionInstall(app: Express): void {
    app.post(
      [Config.Server.apiPath + '/admin/extensions/install'],
      AuthenticationMWs.authenticate,
      AuthenticationMWs.authorise(UserRoles.Admin),
      ServerTimingMWs.addServerTiming,
      ExtensionMWs.installExtension,
      RenderingMWs.renderResult
    );
  }

  private static addExtensionReload(app: Express): void {
    app.post(
      [Config.Server.apiPath + '/admin/extensions/reload'],
      AuthenticationMWs.authenticate,
      AuthenticationMWs.authorise(UserRoles.Admin),
      ServerTimingMWs.addServerTiming,
      ExtensionMWs.reloadExtension,
      RenderingMWs.renderResult
    );
  }

  private static addExtensionDelete(app: Express): void {
    app.post(
      [Config.Server.apiPath + '/admin/extensions/delete'],
      AuthenticationMWs.authenticate,
      AuthenticationMWs.authorise(UserRoles.Admin),
      ServerTimingMWs.addServerTiming,
      ExtensionMWs.deleteExtension,
      RenderingMWs.renderResult
    );
  }

}
