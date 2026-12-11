import {IExtensionMessengers} from '../IExtension';
import {DynamicConfig} from '../../../../common/entities/DynamicConfig';
import {MediaDTOWithThPath, Messenger} from '../../messenger/Messenger';
import {ExtensionMessenger} from '../../messenger/ExtensionMessenger';
import {MessengerRepository} from '../../messenger/MessengerRepository';
import {ILogger} from '../../../Logger';
import {ExtensionResourceTracker} from './ExtensionResourceTracker';

export class ExtensionMessengerHandler implements IExtensionMessengers {

  /** The messengers of this extension, by name. */
  private readonly own = new Map<string, Messenger>();

  constructor(private readonly extLogger: ILogger,
              private readonly resources: ExtensionResourceTracker) {
  }

  /**
   * A name that the app or another extension already uses is logged and skipped. Adding one of its own names again replaces it.
   */
  addMessenger<C extends Record<string, unknown>>(name: string, config: DynamicConfig[], callbacks: {
    sendMedia: (config: C, media: MediaDTOWithThPath[]) => Promise<void>
  }): void {
    const existing = MessengerRepository.Instance.get(name);
    if (existing && existing !== this.own.get(name)) {
      this.extLogger.error(`Skipping messenger ${name}: the app or another extension already has a messenger with this name.`);
      return;
    }
    const em = new ExtensionMessenger(name, config, callbacks);
    this.resources.track('messenger ' + name, () => {
      if (existing) {
        this.extLogger.silly('Replacing Messenger:', name);
        MessengerRepository.Instance.remove(existing);
      } else {
        this.extLogger.silly('Adding new Messenger:', name);
      }
      MessengerRepository.Instance.register(em);
      this.own.set(name, em);
    }, () => {
      // only this one: it may have been replaced since
      if (MessengerRepository.Instance.get(name) === em) {
        MessengerRepository.Instance.remove(em);
      }
    });
  }

}
