import {Config} from '../../../common/config/private/Config';

/**
 * Where the routes of the extensions are mounted: `<apiPath>/extension/<extensionId>/...`.
 * The admin routes of the extension settings are under it too (see ExtensionRouter).
 */
export const EXTENSION_API_PATH = Config.Server.apiPath + '/extension';
