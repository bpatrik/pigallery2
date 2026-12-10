import {Config} from '../../../common/config/private/Config';
import {ExtensionActionUtils} from '../../../common/ExtensionActionUtils';

/**
 * Where the routes of the extensions are mounted: `<apiPath>/extension/<extensionId>/...`.
 * Only the extensions' own routes are there: the app's routes of the extensions are elsewhere (see ExtensionRouter).
 */
export const EXTENSION_API_PATH = Config.Server.apiPath + '/extension';

/**
 * The api path of an extension's route, e.g. `/pgapi/extension/my-ext/stats` (the id encoded), for the logs and the extension.
 */
export const extensionApiPath = (extensionId: string, routePath = ''): string =>
  Config.Server.apiPath + ExtensionActionUtils.extensionPath(extensionId) + routePath;
