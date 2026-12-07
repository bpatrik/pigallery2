import {UserRoles} from '../UserDTO';
import {CameraMetadata, FaceRegion, PositionMetaData} from '../PhotoDTO';
import {MediaDimension, MediaDTO} from '../MediaDTO';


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
 * What a click on an action does, as the browser gets it: the built-in form popup (or none), see {@link UIFormActionRunDTO},
 * or the extension's custom element, see {@link UIElementActionRunDTO}. Never both.
 */
export type UIActionRunDTO = UIFormActionRunDTO | UIElementActionRunDTO;

/**
 * A click runs the handler after the form popup, or straight away without `form`.
 */
export interface UIFormActionRunDTO {
  form?: UIFormDTO;
  element?: never;
  after?: UIActionAfter;
}

/**
 * A click shows the extension's custom element as the popup; it submits the data of the handler.
 */
export interface UIElementActionRunDTO {
  /** The tag of the extension's custom element. */
  element: string;
  form?: never;
  after?: UIActionAfter;
}

/**
 * An action as the browser gets it. Without `action`, it is only an indicator (not clickable).
 */
export interface UIActionDTO extends UIActionBase {
  action?: UIActionRunDTO;
}

/**
 * A client module of an extension, as the browser gets it.
 */
export interface UIClientModuleDTO {
  /** Relative to the api path, with a version that changes with the file, e.g. '/extension/my-ext/ui/files/client/index.js?v=1700000000000'. */
  url: string;
}

/**
 * The UI contributions of an extension that the current user may see.
 */
export interface UIExtensionDTO {
  extensionId: string;
  actions: UIActionDTO[];
  /** The client modules the user may load: they define the custom elements of the extension. */
  modules: UIClientModuleDTO[];
}

/**
 * A text in several languages, by locale (e.g. `{en: 'Add a tag', de: 'Tag hinzufügen'}`), or one text for every language.
 */
export type LocalizedText = string | Record<string, string>;

/**
 * What every custom element of an extension gets in its `context`: who uses the app, in which language,
 * and helpers to reach the extension's own routes and the app.
 */
export interface ExtensionClientContext {
  /** The version of the context. It only grows when a member changes in a way that breaks existing elements. */
  apiVersion: 1;
  /** The id of your extension. */
  extensionId: string;
  /** Who uses the app; null if nobody is logged in. A sharing link is a `LimitedGuest`. */
  user: { id: number, name: string, role: UserRoles } | null;
  /** The language of the app, e.g. 'en' or 'de'. */
  locale: string;
  /**
   * The text in the app's language: its locale (e.g. 'pt-BR'), then its language ('pt'), then 'en', then the first one.
   */
  t(text: LocalizedText): string;
  /**
   * Your extension's routes (see `extension.RESTApi`). Paths are relative to them: `api.getJson('/stats')` calls
   * `<apiPath>/extension/<extensionId>/stats`. A convenience, not a sandbox: your module runs with the user's rights in the app.
   */
  api: {
    /** The url of a route, e.g. for an `<img src>` or `fetch()`. */
    url(path: string): string;
    /** Resolves with the route's result; rejects with the server's error message. */
    getJson<T = unknown>(path: string, query?: Record<string, unknown>): Promise<T>;
    /** Posts `body` as JSON; resolves with the route's result, rejects with the server's error message. */
    postJson<T = unknown>(path: string, body?: unknown): Promise<T>;
  };
  /**
   * Opens a page of the app, e.g. `navigate('/search/' + encodeURIComponent(query))`: a path that starts with '/',
   * without the app's base url. Resolves with false if the navigation was cancelled; rejects for any other url.
   */
  navigate(url: string): Promise<boolean>;
  /** Shows a message in the corner of the app, like the app's own ones. */
  toast: {
    success(text: string): void;
    info(text: string): void;
    warning(text: string): void;
    error(text: string): void;
  };
}

/**
 * What the custom element of an action's popup gets as its `context` property: the shared {@link ExtensionClientContext} and the popup's own members.
 * `navigate()` closes the popup once the new page is open.
 * @typeParam D - what the element submits; the handler gets it as `data`
 */
export interface UIActionElementContext<D = unknown> extends ExtensionClientContext {
  /** The media the action runs on. Always a list: one item from a media tile. */
  items: MediaDTO[];
  /**
   * Runs the action's handler on the server with `data`, then the action's `after`, and closes the popup.
   * On an error the popup stays open and shows it, and the promise rejects with the server's message.
   */
  submit(data: D): Promise<void>;
  /** Closes the popup without running the action. */
  close(): void;
}

/**
 * The body of the route that runs an action: `POST <apiPath>/extension/<extensionId>/ui/action/<actionId>`.
 * The app sends it after a click (and the popup); extensions don't call the route themselves.
 */
export interface UIActionRequestBody {
  /**
   * The paths of the media to run the action on, relative to the media folder (e.g. '2024/trip/lake.jpg').
   * A list, so the same route serves every place a button can be: a media tile sends one item,
   * a later placement for several selected photos sends all of them in one request.
   * The server checks them as a whole (the request fails if the user may not see one of them),
   * then calls the handler once per item.
   */
  items: string[];
  /**
   * What the popup sent, the same for every item: the form's {@link UIFormData}, what the custom element submitted,
   * or `{}` without a popup. It comes from the browser: the handler must check it.
   */
  data: unknown;
}
