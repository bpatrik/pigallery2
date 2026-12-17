import {IExtensionConfig} from '../IExtension';
import {Config} from '../../../../common/config/private/Config';
import {ServerExtensionsEntryConfig} from '../../../../common/config/private/subconfigs/ServerExtensionsConfig';

export class ExtensionConfig<C> implements IExtensionConfig<C> {

  /**
   * @param configKey - the extension id: its key in Config.Extensions.extensions (and its folder name)
   */
  constructor(private readonly configKey: string) {
  }


  public getConfig(): C {
    const c = Config.Extensions.extensions[this.configKey] as ServerExtensionsEntryConfig;

    return c?.configs as C;
  }


}
