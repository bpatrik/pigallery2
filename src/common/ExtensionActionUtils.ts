import {UserRoles} from './entities/UserDTO';
import {MediaDTO, MediaDTOUtils} from './entities/MediaDTO';
import {IMetadataFilter, UIInfoPanelRow, UIWhen} from './entities/extension/IClientUIConfig';

export const ExtensionActionUtils = {

  /**
   * The rows of the lightbox's info panel, in the order it shows them.
   */
  infoPanelRows: ['title', 'folder', 'file', 'livePhoto', 'date', 'video', 'camera', 'rating', 'keywords', 'location', 'map'] as readonly UIInfoPanelRow[],

  /**
   * The role an action needs if its `when.minRole` is not set: a clickable action is not for sharing links by default.
   */
  defaultMinRole: (clickable: boolean): UserRoles => clickable ? UserRoles.User : UserRoles.LimitedGuest,

  /**
   * The routes of an extension, relative to the api path: '/extension/<extensionId>', the id encoded.
   * The id is the extension's folder name, so it may have any character a folder name has.
   */
  extensionPath: (extensionId: string): string =>
    '/extension/' + encodeURIComponent(extensionId),

  /**
   * The url of an extension's page in the app, without the app's base url. Also encodes '(' and ')': Angular's router can't parse them in a path.
   */
  pagePath: (extensionId: string, pageId: string): string =>
    '/ext/' + encodeURIComponent(extensionId).replace(/\(/g, '%28').replace(/\)/g, '%29') + '/' + pageId,

  /**
   * The route that runs an action, relative to the api path.
   */
  actionPath: (extensionId: string, actionId: string): string =>
    ExtensionActionUtils.extensionPath(extensionId) + '/ui/action/' + actionId,

  /**
   * The route that serves a client file of an extension, relative to the api path.
   * @param relativePath - inside the extension folder, with '/' separators
   */
  clientFilePath: (extensionId: string, relativePath: string): string =>
    ExtensionActionUtils.extensionPath(extensionId) + '/ui/files/' + relativePath.split('/').map(encodeURIComponent).join('/'),

  /**
   * True if the role reaches `when.minRole` (or it is not set).
   */
  matchesRole: (when: UIWhen | undefined, role: UserRoles | undefined): boolean =>
    when?.minRole === undefined || (role !== undefined && role >= when.minRole),

  /**
   * True if the file name ends with one of the extensions (without the dot), in any case: 'a.tar.gz' matches 'gz' and 'tar.gz'.
   */
  matchesFileExtension: (fileExtensions: string[], name: string): boolean => {
    const lower = name.toLocaleLowerCase('en');
    return fileExtensions.some(e => lower.endsWith('.' + e.toLocaleLowerCase('en')));
  },

  /**
   * True if every given part of `when` matches the media and the role.
   */
  matchesWhen: (when: UIWhen | undefined, media: MediaDTO, role: UserRoles | undefined): boolean => {
    if (!when) {
      return true;
    }
    if (!ExtensionActionUtils.matchesRole(when, role)) {
      return false;
    }
    if (when.media === 'photo' && !MediaDTOUtils.isPhoto(media)) {
      return false;
    }
    if (when.media === 'video' && !MediaDTOUtils.isVideo(media)) {
      return false;
    }
    if (when.fileExtensions && !ExtensionActionUtils.matchesFileExtension(when.fileExtensions, media.name)) {
      return false;
    }
    return !when.metadata?.length || ExtensionActionUtils.matchesMetadata(when.metadata, media.metadata);
  },

  /**
   * True if every filter matches (AND).
   */
  matchesMetadata: (filters: IMetadataFilter[], metadata: unknown): boolean =>
    filters.every(filter => {
      // the field path, e.g. 'rating' or 'size.width'
      let fieldValue: unknown = metadata;
      for (const part of filter.field.split('.')) {
        if (fieldValue === undefined || fieldValue === null) {
          break;
        }
        fieldValue = (fieldValue as Record<string, unknown>)[part];
      }

      if (fieldValue === undefined || fieldValue === null) {
        // a missing field (e.g. a photo without keywords) does not contain anything
        return filter.comparator === '!contains';
      }

      switch (filter.comparator) {
        case '>=':
          return (fieldValue as number | string) >= filter.value;
        case '<=':
          return (fieldValue as number | string) <= filter.value;
        case '==':
          return fieldValue == filter.value; // loose equality: '4' matches 4
        case 'contains':
          return contains(fieldValue, filter.value);
        case '!contains':
          return !contains(fieldValue, filter.value);
        default:
          return false;
      }
    })
};

/**
 * Arrays (e.g. keywords): exact item match. Strings (e.g. caption): substring match.
 */
const contains = (fieldValue: unknown, value: string | number): boolean => {
  if (Array.isArray(fieldValue)) {
    return fieldValue.some(item => item == value); // loose equality, like '=='
  }
  if (typeof fieldValue === 'string') {
    return fieldValue.includes(String(value));
  }
  return false;
};
