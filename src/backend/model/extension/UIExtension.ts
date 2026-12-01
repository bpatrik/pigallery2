import {ExtensionObject} from './ExtensionObject';
import {IClientMediaButtonConfig} from '../../../common/entities/extension/IClientUIConfig';
import {UserRoles} from '../../../common/entities/UserDTO';
import {ExtensionMediaRequest, IUIExtension} from './IExtension';
import {Logger} from '../../Logger';

export class UIExtension<C> implements IUIExtension<C> {
  public buttonConfigs: IClientMediaButtonConfig[] = [];

  constructor(private extensionObject: ExtensionObject<C>) {
  }

  public addMediaButton(buttonConfig: IClientMediaButtonConfig, serverSB?: (req: ExtensionMediaRequest) => Promise<void>): void {
    this.buttonConfigs.push(buttonConfig);
    // api path isn't set
    if (!buttonConfig.apiPath) {
      if (typeof serverSB === 'function') {
        Logger.warn('[UIExtension]', `Button config ${buttonConfig.name} has no apiPath, but has callback function. This is not supported.`);
      }
      return;
    }
    if (typeof serverSB !== 'function') {
      Logger.warn('[UIExtension]', `Button config ${buttonConfig.name} has an apiPath, but no callback function. Clicking it fails.`);
      return;
    }
    this.extensionObject.RESTApi.post.mediaJsonResponse([buttonConfig.apiPath], buttonConfig.minUserRole || UserRoles.LimitedGuest, !buttonConfig.skipDirectoryInvalidation, serverSB);
  }
}
