import {IExtensionEvents, IExtensionObject} from '../IExtension';
import {ExtensionApp} from './ExtensionApp';
import {ExtensionDB} from './ExtensionDB';
import {ProjectPath} from '../../../ProjectPath';
import {ExpressRouterWrapper} from './ExpressRouterWrapper';
import {createLoggerWrapper} from '../../../Logger';
import * as express from 'express';
import {ExtensionMessengerHandler} from './ExtensionMessengerHandler';
import {ExtensionConfig} from './ExtensionConfig';
import {UIExtension} from './ui/UIExtension';
import {ExtensionEventsTracker} from './ExtensionEventsTracker';
import {ExtensionGallery} from './ExtensionGallery';
import {ExtensionResourceTracker} from './ExtensionResourceTracker';
import {Config} from '../../../../common/config/private/Config';

export class ExtensionObject<C> implements IExtensionObject<C> {

  public readonly _app;
  public readonly config;
  public readonly db;
  public readonly paths;
  public readonly Logger;
  public readonly events;
  public readonly RESTApi;
  public readonly messengers;
  public readonly ui;
  public readonly apiVersion: string;
  public readonly gallery = new ExtensionGallery();
  /** The REST API routes of this extension. They go away with this object on clean up. */
  public readonly router = express.Router();
  /** The routes of the UI actions. They come before {@link router}, so the extension's own routes can't shadow them. */
  public readonly uiRouter = express.Router();
  /**
   * Undoes what the extension registered, see ExtensionManager.cleanUpSingleExtension.
   * The routers, UI actions and client modules above need no undo: they go away with this object.
   */
  public readonly resources: ExtensionResourceTracker;

  /**
   * @param extensionId - Unique ID used internally to track this extension instance (may have _1, _2 suffix if name collision occurs)
   * @param extensionName - Display name of the extension (typically from package.json)
   * @param folder - Folder name where the extension is stored (also used as config key in Config.Extensions.extensions)
   * @param events - Extension events for hooking into gallery functionality
   */
  constructor(public readonly extensionId: string,
              public readonly extensionName: string,
              public readonly folder: string,
              events: IExtensionEvents) {
    const logger = createLoggerWrapper(`[Extension][${extensionId}]`);
    this.resources = new ExtensionResourceTracker(logger);
    this._app = new ExtensionApp();
    this.config = new ExtensionConfig<C>(folder);
    this.db = new ExtensionDB(logger, this.resources);
    this.paths = ProjectPath;
    this.Logger = logger;
    this.events = new ExtensionEventsTracker(events, this.resources).events;
    this.RESTApi = new ExpressRouterWrapper(this.router, extensionId, logger);
    this.messengers = new ExtensionMessengerHandler(logger, this.resources);
    this.ui = new UIExtension(this);
    this.apiVersion = Config.Environment.appVersion ?? '';
  }

}
