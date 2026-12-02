import {Express} from 'express';
import { ServerTimingMWs } from '../../middlewares/ServerTimingMWs';
import { AuthenticationMWs } from '../../middlewares/user/AuthenticationMWs';
import {ExtensionManager} from '../../model/extension/ExtensionManager';
import {RenderingMWs} from '../../middlewares/RenderingMWs';
import {UserRoles} from '../../../common/entities/UserDTO';
import {ExtensionMWs} from '../../middlewares/admin/ExtensionMWs';

export class ExtensionRouter {
  public static route(app: Express): void {
    this.addUIConfig(app);
    this.addExtensionList(app);
    this.addExtensionInstall(app);
    this.addExtensionReload(app);
    this.addExtensionDelete(app);
  }

  // also for guests and the login page: it is filtered by the role of the session
  private static addUIConfig(app: Express): void {
    app.get(
      [ExtensionManager.EXTENSION_API_PATH + '/ui-config'],
      AuthenticationMWs.tryAuthenticate,
      ServerTimingMWs.addServerTiming,
      ExtensionMWs.getUIConfig,
      RenderingMWs.renderResult
    );
  }

  private static addExtensionList(app: Express): void {
    app.get(
      [ExtensionManager.EXTENSION_API_PATH+'/list'],
      AuthenticationMWs.authenticate,
      AuthenticationMWs.authorise(UserRoles.Admin),
      ServerTimingMWs.addServerTiming,
      ExtensionMWs.getExtensionList,
      RenderingMWs.renderResult
    );
  }

  private static addExtensionInstall(app: Express): void {
    app.post(
      [ExtensionManager.EXTENSION_API_PATH+'/install'],
      AuthenticationMWs.authenticate,
      AuthenticationMWs.authorise(UserRoles.Admin),
      ServerTimingMWs.addServerTiming,
      ExtensionMWs.installExtension,
      RenderingMWs.renderResult
    );
  }

  private static addExtensionReload(app: Express): void {
    app.post(
      [ExtensionManager.EXTENSION_API_PATH+'/reload'],
      AuthenticationMWs.authenticate,
      AuthenticationMWs.authorise(UserRoles.Admin),
      ServerTimingMWs.addServerTiming,
      ExtensionMWs.reloadExtension,
      RenderingMWs.renderResult
    );
  }

  private static addExtensionDelete(app: Express): void {
    app.post(
      [ExtensionManager.EXTENSION_API_PATH+'/delete'],
      AuthenticationMWs.authenticate,
      AuthenticationMWs.authorise(UserRoles.Admin),
      ServerTimingMWs.addServerTiming,
      ExtensionMWs.deleteExtension,
      RenderingMWs.renderResult
    );
  }

}
