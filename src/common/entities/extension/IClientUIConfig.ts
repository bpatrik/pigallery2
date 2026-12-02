import {UserRoles} from '../UserDTO';
import {CameraMetadata, FaceRegion, PositionMetaData} from '../PhotoDTO';
import {MediaDimension} from '../MediaDTO';


export type IClientMediaFields = 'title' | 'caption' | 'cameraData' | 'positionData' |
  'faces' | 'keywords' | 'size' | 'creationDate' | 'creationDateOffset' | 'bitRate' |
  'duration' | 'fileSize' | 'fps';

export interface IClientSVGIconConfig {
  /**
   * SVG path viewBox, '0 0 512 512' if not set. See: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/viewBox
   */
  viewBox?: string;
  /**
   * Content elements (paths, circles, rects) of the SVG icon. Icons used on the map: fontawesome.com/icons.
   */
  items: string;
}

export type MetadataFilterComparator = '>=' | '<=' | '==' | 'contains' | '!contains';

export interface IMetadataFilter {
  /** Path of a metadata field, e.g. 'rating' or 'size.width'. */
  field: string;
  comparator: MetadataFilterComparator;
  value: string | number;
}

/**
 * When a UI contribution shows up. All the given fields must match.
 * It only hides UI: the server enforces `minRole` on the routes it generates, but not on your own endpoints.
 */
export interface UIWhen {
  /**
   * The lowest role that sees it.
   * Default: `User` for an action with a handler, `LimitedGuest` (everyone, also sharing links) otherwise.
   */
  minRole?: UserRoles;
  /** Only photos or only videos. */
  media?: 'photo' | 'video';
  /**
   * Matched against the metadata of the media, e.g.:
   * [
   *   {field: 'rating', comparator: '==', value: 4}, // matches if rating is 4
   *   {field: 'size.width', comparator: '>=', value: 400}, // matches if width is >= 400px
   *   {field: 'keywords', comparator: 'contains', value: 'favorite'}, // matches if the keywords include 'favorite'
   *   {field: 'keywords', comparator: '!contains', value: 'favorite'} // matches if they don't (or if there are no keywords)
   * ]
   * 'contains' and '!contains' work on arrays (exact item match) and on strings (substring match).
   * Matching is case-sensitive. On other field types (e.g. numbers) 'contains' never matches, so '!contains' always does.
   */
  metadata?: IMetadataFilter[];
}

export interface UIFormField {
  /**
   * Id of the field: its key in `data.customFields`.
   */
  id: string;
  type: 'string' | 'number' | 'boolean';
  /**
   * Label of the field, shown in the popup.
   */
  label: string;
  /**
   * Default value of the field, of its type.
   */
  defaultValue?: string | number | boolean;
  /**
   * Keep the last value for the next popup of the same action (e.g. to add the same keyword to many photos).
   */
  keepValue?: boolean;
  /**
   * The field must be filled in; a boolean must be true.
   */
  required?: boolean;
}

/**
 * The built-in form popup of an action.
 */
export interface UIFormDTO {
  /** Header of the popup, the action's `label` if not set. */
  header?: string;
  /** Text above the fields. */
  body?: string;
  /** Text of the submit button. */
  submitLabel?: string;
  /** Existing metadata of the media to show as editable fields. They arrive as `data.fields`, with their own types. */
  fields?: IClientMediaFields[];
  /** Your own fields. They arrive as `data.customFields`. */
  customFields?: UIFormField[];
}

/**
 * What the form popup sends: the keys are the field ids, the values what the user entered.
 */
export interface UIFormData {
  /**
   * The metadata fields of the form, as the user left them (with their original type: objects, lists and numbers).
   * A number the user cleared is null, so saving the field clears it too.
   * They come from the browser: check them before you save them.
   */
  fields?: {
    title?: string,
    caption?: string,
    cameraData?: CameraMetadata,
    positionData?: PositionMetaData,
    /** The faces of the media, maybe renamed: each keeps its region, so the popup can't add or remove one. */
    faces?: FaceRegion[],
    size?: MediaDimension,
    creationDate?: number,
    creationDateOffset?: string,
    bitRate?: number | null,
    duration?: number,
    fileSize?: number,
    fps?: number | null,
    keywords?: string[]
  };
  customFields?: Record<string, string | number | boolean>;
}

/** What an action works on. Later releases add more. */
export type UIActionTarget = 'media';
/** Where an action's button appears. Later releases add more (e.g. the lightbox). */
export type UIActionPlacement = 'mediaTile';
/** What the app does after the action succeeded. */
export type UIActionAfter = 'none' | 'reloadContent' | 'reloadSite';

/**
 * The parts of an action that the browser gets too.
 */
export interface UIActionBase {
  /** Unique within the extension; letters, digits, '-' and '_'. */
  id: string;
  /** Tooltip and screen-reader label of the button; the header of the popup, if it has none. */
  label: string;
  /** Icon of the button, e.g. from https://fontawesome.com */
  svgIcon: IClientSVGIconConfig;
  target: UIActionTarget;
  /** Where the button appears; nothing appears where the action doesn't ask for it. */
  placements: UIActionPlacement[];
  when?: UIWhen;
  /** Media tiles: always shown, not only on hover. */
  alwaysVisible?: boolean;
}

/**
 * An action as the browser gets it. Without `action`, it is only an indicator (not clickable).
 */
export interface UIActionDTO extends UIActionBase {
  action?: {
    form?: UIFormDTO;
    after?: UIActionAfter;
  };
}

/**
 * The UI contributions of an extension that the current user may see.
 */
export interface UIExtensionDTO {
  extensionId: string;
  actions: UIActionDTO[];
}

/**
 * The body of the route that runs an action: the media paths (relative to the media folder) and the form data.
 */
export interface UIActionRequestBody<D = UIFormData> {
  items: string[];
  data: D;
}
