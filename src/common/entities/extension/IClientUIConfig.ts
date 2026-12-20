import {UserRoles} from '../UserDTO';
import {CameraMetadata, FaceRegion, PositionMetaData} from '../PhotoDTO';
import {MediaDimension, MediaDTO} from '../MediaDTO';
import {FileDTO} from '../FileDTO';
import {SubDirectoryDTO} from '../DirectoryDTO';
import {SearchQueryDTO} from '../SearchQueryDTO';
import {IAutoCompleteItem} from '../AutoCompleteItem';
import {IExtensionEvent} from './IExtensionEvent';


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
   * Default: `User` for an action with a handler and for a section, `LimitedGuest` (everyone, also sharing links) for an indicator.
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
  /**
   * Only media with one of these file extensions, without the dot and in any case, e.g. `['mkv', 'avi']`.
   * Useful for a file type an extension adds to the index itself (e.g. through `DiskManager.scanDirectory`).
   */
  fileExtensions?: string[];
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

/**
 * What an action works on. Later releases add more.
 * - `media`: one photo or video; its buttons are on the tiles and in the lightbox, see {@link UIActionPlacements}.
 * - `gallery`: the folder or search that is open; its button is in the gallery navbar, see {@link UIGalleryActionPlacements}.
 */
export type UIActionTarget = 'media' | 'gallery';
/**
 * Where the button of a media action (`target: 'media'`) appears, with the options of each place. A place that is not listed shows nothing.
 * | place       | where                                                                       | `when` is checked against                 |
 * |-------------|-----------------------------------------------------------------------------|-------------------------------------------|
 * | `mediaTile` | an icon on the photo's tile in the grid                                     | the media of the tile                     |
 * | `lightbox`  | an icon in the top bar of the lightbox (the full-size view), or an item in its ☰ menu | the media shown, again on next / previous |
 * | `infoPanel` | a button with icon and label in the lightbox's info panel: at its top, or after one of its rows | the media shown, again on next / previous |
 *
 * E.g. `{mediaTile: {show: 'always'}, lightbox: {}}`: always on the tiles, and in the lightbox (in its menu on a phone).
 * The same action may be in several places: one handler and one route serve all of them.
 * An unknown place (e.g. of a later version) is logged and dropped; the action needs at least one known place.
 */
export interface UIActionPlacements {
  mediaTile?: UIMediaTilePlacement;
  lightbox?: UILightboxPlacement;
  infoPanel?: UIInfoPanelPlacement;
}

export interface UIMediaTilePlacement {
  /** `hover` (default): only while the mouse is over the tile or it has the focus, so not on phones; `always`: all the time, e.g. a badge. */
  show?: 'hover' | 'always';
}

/**
 * `topBar`: an icon in the lightbox's top bar; `menu`: an item with icon and label in its ☰ menu.
 */
export type UILightboxSpot = 'topBar' | 'menu';

export interface UILightboxPlacement {
  /** On small screens (below 768px, e.g. phones), where the top bar has little room. Default: `menu`. */
  smallScreen?: UILightboxSpot;
  /** On bigger screens (768px and up). Default: `topBar`. */
  bigScreen?: UILightboxSpot;
}

/**
 * A row of the lightbox's info panel, from top to bottom:
 * `title` (title and caption), `folder` (only on a search), `file` (name, size, resolution), `livePhoto` (its video),
 * `date`, `video` (length, bit rate), `camera`, `rating`, `keywords` (and faces), `location` and `map` (always last, at the bottom).
 * A row shows only if the media has its data; `file` and `map` always do.
 */
export type UIInfoPanelRow = 'title' | 'folder' | 'file' | 'livePhoto' | 'date' | 'video' | 'camera' | 'rating' | 'keywords' | 'location' | 'map';

export interface UIInfoPanelPlacement {
  /**
   * Show it right after this row, e.g. `'camera'` for a button about the camera data. Default: at the top of the panel.
   * If the media has no such row (e.g. a photo without camera data), it shows after the closest row above it that does.
   * In one place the buttons come first, then the sections.
   */
  after?: UIInfoPanelRow;
}

/** A place a button of a media action can be in: a key of {@link UIActionPlacements}. */
export type UIActionPlacement = keyof UIActionPlacements;

/**
 * Where the button of a gallery action (`target: 'gallery'`) appears. A place that is not listed shows nothing.
 * | place        | where                                                                                   |
 * |--------------|-----------------------------------------------------------------------------------------|
 * | `galleryNavbar` | an icon in the gallery navbar (the bar above the folders and photos, with the breadcrumb), left of the app's own buttons (zip download, all subfolders) |
 *
 * An unknown place (e.g. of a later version) is logged and dropped; the action needs at least one known place.
 */
export interface UIGalleryActionPlacements {
  galleryNavbar?: UIGalleryNavbarPlacement;
}

export interface UIGalleryNavbarPlacement {
  /** The pages it shows on. Default: all of them. */
  views?: UIGalleryView[];
}

/** A place a button of a gallery action can be in: a key of {@link UIGalleryActionPlacements}. */
export type UIGalleryActionPlacement = keyof UIGalleryActionPlacements;

/**
 * When the button of a gallery action shows: only the role counts, the rest of {@link UIWhen} is about one media.
 * Where it shows is `placements.galleryNavbar.views`.
 */
export type UIGalleryActionWhen = Pick<UIWhen, 'minRole'>;
/**
 * What the app does after the action succeeded:
 * - `none`: nothing more (a success message shows anyway).
 * - `reloadContent`: reloads the folder or search that is open. An open lightbox stays on the same media with its new data;
 *   if the media is not there anymore, it shows the next one (the last one, if it was the last); if nothing is left, it closes.
 * - `reloadSite`: reloads the whole page.
 */
export type UIActionAfter = 'none' | 'reloadContent' | 'reloadSite';

/**
 * What every action has, whatever it works on.
 */
interface UIActionCommon {
  /** Unique within the extension (across both targets); letters, digits, '-' and '_'. */
  id: string;
  /** Tooltip and screen-reader label of the button; the header of the popup, if it has none. */
  label: string;
  /** Icon of the button, e.g. from https://fontawesome.com */
  svgIcon: IClientSVGIconConfig;
}

/**
 * The parts of a media action that the browser gets too: its button is on one photo or video.
 */
export interface UIMediaActionBase extends UIActionCommon {
  target: 'media';
  /** Where the button appears, and how in each place; nothing appears where the action doesn't ask for it. */
  placements: UIActionPlacements;
  when?: UIWhen;
}

/**
 * The parts of a gallery action that the browser gets too: its button is about the folder or search that is open.
 */
export interface UIGalleryActionBase extends UIActionCommon {
  target: 'gallery';
  /** Where the button appears; nothing appears where the action doesn't ask for it. */
  placements: UIGalleryActionPlacements;
  when?: UIGalleryActionWhen;
}

/**
 * The parts of an action that the browser gets too: a media action or a gallery action, by its `target`.
 */
export type UIActionBase = UIMediaActionBase | UIGalleryActionBase;

/**
 * What a click on an action does, as the browser gets it: the built-in form popup (or none), see {@link UIFormActionRunDTO},
 * or the extension's element, see {@link UIElementActionRunDTO}. Never both.
 */
export type UIActionRunDTO = UIFormActionRunDTO | UIElementActionRunDTO;

/**
 * A click runs the handler after the form popup, or straight away without `form`.
 * A gallery action's form has no `fields`: they are the metadata of one media.
 */
export interface UIFormActionRunDTO {
  form?: UIFormDTO;
  element?: never;
  after?: UIActionAfter;
}

/**
 * A click shows the extension's element as the popup; it submits the data of the handler.
 */
export interface UIElementActionRunDTO {
  /** The path of the element's client module, as {@link UIClientModuleDTO.path}. */
  element: string;
  form?: never;
  after?: UIActionAfter;
}

/**
 * A media action as the browser gets it. Without `action`, it is only an indicator (not clickable).
 */
export interface UIMediaActionDTO extends UIMediaActionBase {
  action?: UIActionRunDTO;
}

/**
 * A gallery action as the browser gets it. Without `action`, it is only an indicator (not clickable).
 */
export interface UIGalleryActionDTO extends UIGalleryActionBase {
  action?: UIActionRunDTO;
}

/**
 * An action as the browser gets it, by its `target`.
 */
export type UIActionDTO = UIMediaActionDTO | UIGalleryActionDTO;

/**
 * Where a section shows, with the options of each place. A place that is not listed shows nothing.
 * A section is either in the gallery or about one media (in the info panel, the lightbox and/or on the tiles),
 * or shows the media itself (`lightboxContent` and/or `mediaTileContent`), never two of them:
 * their elements get different data or environments, see the table. For several, add several sections.
 * | place     | where                                                              | the element's `onChange` gets            |
 * |-----------|--------------------------------------------------------------------|----------------------------------------|
 * | `gallery` | on the page of a folder or a search, see {@link UIGallerySectionPlacement} | {@link UIGallerySectionData} |
 * | `infoPanel` | in the lightbox's info panel: at its top, or after one of its rows, see {@link UIInfoPanelPlacement} | {@link UIMediaSectionData} |
 * | `lightbox` | in the lightbox, see {@link UILightboxSectionPlacement} | {@link UIMediaSectionData} |
 * | `mediaTile` | on the tiles of the grid, as a layer over the photo, see {@link UIMediaTileSectionPlacement} | {@link UIMediaSectionData} |
 * | `lightboxContent` | in the lightbox, in the place of the photo or video: always or after an error, see {@link UIMediaContentPlacement} | {@link UIMediaSectionData} |
 * | `mediaTileContent` | on the tiles of the grid, in the place of the thumbnail: always or after an error, see {@link UIMediaContentPlacement} | {@link UIMediaSectionData} |
 *
 * E.g. `{gallery: {views: ['root']}}`: at the top of the start page only; `{mediaTile: {show: 'always'}}`: on every tile.
 * An unknown place (e.g. of a later version) is logged and dropped; the section needs at least one known place.
 */
export type UISectionPlacements = UIGallerySectionPlacements | UIMediaSectionPlacements | UIMediaContentPlacements;

/** The placements of a section in the gallery. Its element is a {@link UIGallerySectionElement}. */
export interface UIGallerySectionPlacements {
  gallery: UIGallerySectionPlacement;
  infoPanel?: never;
  lightbox?: never;
  mediaTile?: never;
  lightboxContent?: never;
  mediaTileContent?: never;
}

/**
 * The placements of a section about one media: in the info panel, the lightbox, on the tiles of the grid, or several of them.
 * Its element is a {@link UIMediaSectionElement}.
 */
export interface UIMediaSectionPlacements {
  gallery?: never;
  infoPanel?: UIInfoPanelPlacement;
  lightbox?: UILightboxSectionPlacement;
  mediaTile?: UIMediaTileSectionPlacement;
  lightboxContent?: never;
  mediaTileContent?: never;
}

/**
 * The placements of an element that shows the media itself, in the place of the app's photo or video:
 * in the lightbox, on the tiles of the grid, or both. Its element is a {@link UIMediaContentElement}.
 */
export interface UIMediaContentPlacements {
  gallery?: never;
  infoPanel?: never;
  lightbox?: never;
  mediaTile?: never;
  lightboxContent?: UIMediaContentPlacement;
  mediaTileContent?: UIMediaContentPlacement;
}

/**
 * When the element takes the place of the media: `always` (the app doesn't load its own photo, video or thumbnail at all),
 * or `error` (the app tries first, and the element takes over only if the browser can't show it,
 * e.g. a video format the browser can't play, or a thumbnail the server couldn't make).
 */
export type UIMediaContentTrigger = 'always' | 'error';

/**
 * Shows the media in the place of the app's own: in the lightbox (`lightboxContent`) or on a tile (`mediaTileContent`).
 * The order when several match (by `when`) a media, also of several extensions:
 * 1. the `always` elements, in the order of the extensions and their sections;
 * 2. the app's own photo or video (or thumbnail on a tile);
 * 3. if the browser can't show that, the `error` elements, in the same order;
 * 4. the app's own error (e.g. "Error during loading the video.").
 * Each one gets the media until it gives up (`giveUp()` of {@link UIMediaContentEnvironment}) or fails
 * (it can't be loaded, or its `onInit` or `onChange` throws): then the next one gets it, as a new element.
 *
 * Every media gets its own element: it is created when the media shows (in the lightbox once its opening animation ended),
 * and removed on next and previous, when the lightbox closes, and when the tile scrolls away. Its `onChange` gets the media once.
 * In the lightbox the app's controls stay on top of it: they keep the clicks, swipes, keys and the slideshow, so the element
 * gets no clicks. A replaced photo can't be zoomed. A video drives the app's video controls through `registerPlayer`.
 * On a tile it is as big as the tile, and a click on it opens the lightbox; it is under the app's own parts of the tile
 * (see {@link UIMediaTileSectionPosition}). Like a tile section, every tile on and near the screen has its own instance: keep it light.
 */
export interface UIMediaContentPlacement {
  on: UIMediaContentTrigger;
}

/** A page of the gallery: `root` the start page (the media folder itself), `folder` any other folder, `search` a search result. */
export type UIGalleryView = 'root' | 'folder' | 'search';

/**
 * Where on the gallery page: `aboveFolders` at the top, above the sub-folders; `belowFolders` below the sub-folders,
 * above the blog and the map; `abovePhotos` right above the photos.
 */
export type UIGallerySectionPosition = 'aboveFolders' | 'belowFolders' | 'abovePhotos';

export interface UIGallerySectionPlacement {
  /** Default: `aboveFolders`. Several sections in one position show in the order of the extensions and their sections. */
  position?: UIGallerySectionPosition;
  /** The pages that show it. Default: all of them. */
  views?: UIGalleryView[];
}

/**
 * Where in the lightbox: `caption` in the block of the caption at the bottom left, under its text. It fades with the controls
 * (unless the user keeps the captions on, key `c`), and inherits the caption's white text and its shadow: keep it small.
 */
export type UILightboxSectionPosition = 'caption';

export interface UILightboxSectionPlacement {
  /** Default (and for now the only one): `caption`. Several sections show in the order of the extensions and their sections. */
  position?: UILightboxSectionPosition;
}

/**
 * Where on a tile: `cover`, a layer as big as the tile, over the photo. It is below the app's own parts of the tile:
 * the buttons of actions (top left), the video and live photo indicators (top right) and the info bar (bottom, on hover).
 * Place your content in it with CSS, e.g. `position: absolute; bottom: 6px; left: 6px`; what overflows the tile is cut off.
 * A click goes through the layer and opens the photo, except on the parts you give `pointer-events: auto` (e.g. your buttons):
 * a click there is yours.
 */
export type UIMediaTileSectionPosition = 'cover';

/**
 * A section on the tiles of the grid, e.g. a rating badge, or a video preview on hover.
 * Every tile has its own instance of the element, and a big screen shows hundreds of tiles: keep it light,
 * e.g. no request per tile in `onInit` or `onChange` for data that one request could load for all of them.
 * Only the tiles on and near the screen have one: the element is created when its tile comes near the screen (`show: 'always'`),
 * or gets the mouse or the focus (`show: 'hover'`), and removed when the tile scrolls away, or loses them (after a short delay).
 * Its `onChange` gets the media of the tile once. A reload that changes the media (e.g. after an action) draws the tile again,
 * with a new element.
 */
export interface UIMediaTileSectionPlacement extends UIMediaTilePlacement {
  /** Default (and for now the only one): `cover`. Several sections show in the order of the extensions and their sections. */
  position?: UIMediaTileSectionPosition;
}

/** A place a section can be in: a key of {@link UISectionPlacements}. */
export type UISectionPlacement = 'gallery' | 'infoPanel' | 'lightbox' | 'mediaTile' | 'lightboxContent' | 'mediaTileContent';

/**
 * The parts of a section that the browser gets too.
 */
export interface UISectionBase {
  /** Unique among the sections of the extension; letters, digits, '-' and '_'. */
  id: string;
  /** Where it shows, and how in each place; it shows nowhere else. */
  placements: UISectionPlacements;
  /**
   * When it shows. The default `minRole` is `User`, so sharing links don't see it.
   * `media`, `metadata` and `fileExtensions` are about one media: they apply in the info panel and the lightbox (checked again on next and previous),
   * and on each tile.
   * The gallery shows many, so there only `minRole` counts.
   */
  when?: UIWhen;
}

/**
 * A section as the browser gets it.
 */
export interface UISectionDTO extends UISectionBase {
  /** The path of the element's client module, as {@link UIClientModuleDTO.path}. */
  element: string;
}

/**
 * What the element of a section in the gallery gets in `onInit` besides the shared context: its `root`.
 * The data it shows comes through `onChange`, see {@link UIGallerySectionElement}.
 */
export interface UIGallerySectionEnvironment extends ExtensionElementEnvironment {
  /** The place it is in: always `'gallery'`. */
  place: 'gallery';
}

/**
 * What the element of a section about one media gets in `onInit` besides the shared context: its `root` and its place.
 * The data it shows comes through `onChange`, see {@link UIMediaSectionElement}.
 */
export interface UIMediaSectionEnvironment extends ExtensionElementEnvironment {
  /**
   * The place it is in, e.g. to style it smaller under the caption of the lightbox than in the info panel,
   * or to show only a small badge on a tile.
   */
  place: 'infoPanel' | 'lightbox' | 'mediaTile';
}

/**
 * What an element that shows the media itself (`placements.lightboxContent` or `placements.mediaTileContent`) gets in `onInit`
 * besides the shared context. The media comes through `onChange`, see {@link UIMediaContentElement}.
 */
export interface UIMediaContentEnvironment extends ExtensionElementEnvironment {
  /** The place it is in: the lightbox or a tile. */
  place: 'lightboxContent' | 'mediaTileContent';
  /**
   * For a video in the lightbox: the `<video>` of the element, so the app's controls drive it like their own video:
   * play and pause (also with a click and the Space key), the progress bar, the volume, the loop setting (key `l`),
   * and the slideshow, which waits until it ends. Call it once the video is in the element's Shadow DOM;
   * start playing yourself, like the app's own video does (`autoplay`). Ignored on a tile and for a photo.
   */
  registerPlayer(video: HTMLVideoElement): void;
  /**
   * The element can't show this media (e.g. its stream failed): the app removes it (calling `onDestroy`)
   * and gives the media to the next element, or shows its own, see {@link UIMediaContentPlacement}.
   */
  giveUp(): void;
}

/**
 * The page of the gallery that is open: the folder or the search, and what it lists.
 * A section in the gallery gets it through `onChange`: first right after `onInit`, then again when another folder or search opens,
 * and when the open one reloads (e.g. after an action). The element is removed on a page that doesn't show it, and when the user leaves the gallery.
 * The popup of a gallery action gets it as `content` ({@link UIGalleryActionElementEnvironment}).
 * It is the app's own data, not a copy: read it, don't change it.
 */
export interface UIGallerySectionData {
  /** The page it is on. */
  view: UIGalleryView;
  /**
   * The folder that is open, relative to the media folder with '/' separators, e.g. `'2024/trip'`; `''` on the start page,
   * null on a search. The same path as `extension.gallery.getDirectory()` takes on the server.
   */
  directory: string | null;
  /** The search that is open; null on a folder. */
  searchQuery: SearchQueryDTO | null;
  /** The media of the folder (not of its sub-folders) or of the search, as the server sent them, before the user's filters. */
  media: MediaDTO[];
  /**
   * The sub-folders of the folder (not deeper ones), or the folders the search found, as the server sent them.
   * The path of one, as `directory` has it, is its `path` followed by its `name`.
   */
  directories: SubDirectoryDTO[];
  /**
   * The other files of the folder or the search that the app reads (not photos or videos), e.g. `.gpx` tracks, `.md` notes and `.pg2conf` settings.
   */
  metaFiles: FileDTO[];
}

/**
 * The data of a section about one media (in the lightbox, its info panel and on the tiles). The element gets it through `onChange`:
 * first right after `onInit`, then again on next and previous, and when the shown media reloads (e.g. after an action).
 * The element is removed when the lightbox or the panel closes, and when `when` stops matching (e.g. on a video, with `when.media: 'photo'`).
 * On a tile it gets the media of the tile once, see {@link UIMediaTileSectionPlacement}.
 */
export interface UIMediaSectionData {
  /** The media the lightbox or the tile shows. */
  media: MediaDTO;
  /**
   * The url of a small thumbnail of the media (also of a video), e.g. for an `<img>` or to read its colours in a canvas.
   * On a tile, the thumbnail the tile shows: the browser has it already.
   * The app built it, also with a base url: use it as it is.
   */
  thumbnailUrl: string;
}

/**
 * The element of a section in the gallery (`placements.gallery`): `onInit` gets its `root`, `onChange` the page to show.
 * E.g. a line about the open folder:
 * ```ts
 * export default class FolderInfo implements UIGallerySectionElement {
 *   readonly tag = 'myext-folder-info';
 *   readonly template = '<p></p>';
 *   private root!: ShadowRoot;
 *   onInit(context: ExtensionClientContext, environment: UIGallerySectionEnvironment): void {
 *     this.root = environment.root;
 *   }
 *   onChange(page: UIGallerySectionData): void {
 *     this.root.querySelector('p')!.textContent = `${page.media.length} photos and videos`;
 *   }
 * }
 * ```
 */
export type UIGallerySectionElement = ExtensionElement<UIGallerySectionEnvironment, UIGallerySectionData>;

/**
 * The element of a section about one media (`placements.infoPanel`, `placements.lightbox` and/or `placements.mediaTile`):
 * like {@link UIGallerySectionElement}, but its `onChange` gets the media, {@link UIMediaSectionData}.
 */
export type UIMediaSectionElement = ExtensionElement<UIMediaSectionEnvironment, UIMediaSectionData>;

/**
 * The element that shows the media itself (`placements.lightboxContent` and/or `placements.mediaTileContent`):
 * `onInit` gets {@link UIMediaContentEnvironment}, `onChange` the media once, {@link UIMediaSectionData}.
 * Fill the whole element (e.g. `:host {display: block; width: 100%; height: 100%}` and a `<video>` with `object-fit: contain`);
 * the app's thumbnail stays below it until it covers it. Stop everything it started (e.g. a stream) in `onDestroy`.
 * E.g. a video player for a format the browser can't play:
 * ```ts
 * export default class StreamPlayer implements UIMediaContentElement {
 *   readonly tag = 'myext-stream-player';
 *   readonly template = '<video playsinline></video>';
 *   readonly styles = ':host, video {display: block; width: 100%; height: 100%; object-fit: contain}';
 *   private environment!: UIMediaContentEnvironment;
 *   private api!: ExtensionClientContext['api'];
 *   onInit(context: ExtensionClientContext, environment: UIMediaContentEnvironment): void {
 *     this.environment = environment;
 *     this.api = context.api;
 *   }
 *   onChange({media}: UIMediaSectionData): void {
 *     const video = this.environment.root.querySelector('video')!;
 *     video.onerror = () => this.environment.giveUp();
 *     video.src = this.api.mediaUrl('/stream', media);
 *     this.environment.registerPlayer(video);
 *     video.play().catch(() => undefined); // autoplay may be blocked: the controls still work
 *   }
 * }
 * ```
 */
export type UIMediaContentElement = ExtensionElement<UIMediaContentEnvironment, UIMediaSectionData>;

/** The tab of a page in the navbar. */
export interface UIPageNavLink {
  /** The name of the tab, also the title of the browser tab. The admin can rename the tab in the settings. */
  name: LocalizedText;
  /** The icon of the page in the navbar's menu, where the tabs are on a phone (on a bigger screen they have no icon). A puzzle piece if not set. */
  svgIcon?: IClientSVGIconConfig;
}

/** Who sees a page. */
export type UIPageWhen = Pick<UIWhen, 'minRole'>;

/**
 * The parts of a page that the browser gets too.
 */
export interface UIPageBase {
  /**
   * Unique among the pages of the extension; letters, digits, '-' and '_'. It is in the url of the page: `/ext/<extension folder>/<id>`.
   * Keep it the same between versions: a renamed id is a new page, with a new tab.
   */
  id: string;
  /** Adds a tab for the page to the navbar, once. Without it the page has no tab, only its url. */
  navLink?: UIPageNavLink;
  /** The default `minRole` is `User`, so sharing links don't get the page. Others see the app's "Page not found". */
  when?: UIPageWhen;
}

/**
 * A page as the browser gets it.
 */
export interface UIPageDTO extends UIPageBase {
  /** The path of the element's client module, as {@link UIClientModuleDTO.path}. */
  element: string;
}

/**
 * What the element of a page gets in `onInit` besides the shared context. The params of the url come through `onChange`.
 */
export interface UIPageEnvironment extends ExtensionElementEnvironment {
  /** The place it is in: always `'page'`. */
  place: 'page';
  /** The url of the page without its params, for `context.navigate()`, e.g. `navigate(path + '?' + params)`. */
  path: string;
}

/**
 * The data of a page. The element gets it through `onChange`: first right after `onInit`, then again on the same instance
 * when the params change (`context.navigate()` to the same page, or the browser's back button).
 */
export interface UIPageData {
  /**
   * The query params of the url, e.g. `?year=2024`. Keep the state of the page in them, so it survives a reload and the back button.
   * A copy: change it and `navigate()` to it. `sk`, `ln` and `p` are the app's own: the page doesn't get them, don't use these names.
   */
  params: URLSearchParams;
}

/**
 * The element of a page (see `extension.ui.addPage()`). It gets the area below the navbar, e.g.:
 * ```ts
 * export default class Timeline implements UIPageElement {
 *   readonly tag = 'myext-timeline';
 *   readonly template = '<h2></h2><button>Next year</button>';
 *   private root!: ShadowRoot;
 *   private year = 0;
 *   onInit(context: ExtensionClientContext, environment: UIPageEnvironment): void {
 *     this.root = environment.root;
 *     this.root.querySelector('button')!.onclick = () => context.navigate(environment.path + '?year=' + (this.year + 1));
 *   }
 *   onChange({params}: UIPageData): void {
 *     this.year = Number(params.get('year') ?? 2024);
 *     this.root.querySelector('h2')!.textContent = String(this.year);
 *   }
 * }
 * ```
 */
export type UIPageElement = ExtensionElement<UIPageEnvironment, UIPageData>;

/**
 * A client module or element of an extension, as the browser gets it.
 */
export interface UIClientModuleDTO {
  /** A module ({@link ExtensionModule}) loads when the app starts; an element ({@link ExtensionElement}) the first time it is needed. */
  kind: 'module' | 'element';
  /** Relative to the extension folder, e.g. 'client/popup.mjs': how actions refer to an element. */
  path: string;
  /** Relative to the api path, with a version that changes with the file, e.g. '/extension/my-ext/ui/files/client/popup.js?v=1700000000000'. */
  url: string;
}

/**
 * The UI contributions of an extension that the current user may see.
 */
export interface UIExtensionDTO {
  extensionId: string;
  actions: UIActionDTO[];
  sections: UISectionDTO[];
  pages: UIPageDTO[];
  /** The client modules and elements the user may load. */
  modules: UIClientModuleDTO[];
}

/**
 * A text in several languages, by locale (e.g. `{en: 'Add a tag', de: 'Tag hinzufügen'}`), or one text for every language.
 */
export type LocalizedText = string | Record<string, string>;

/**
 * What every client module and element of an extension gets as the first argument of its `onInit`: who uses the app, in which language,
 * and helpers to reach the extension's own routes and the app. The same for modules and elements.
 */
export interface ExtensionClientContext {
  /** The version of the context. It only grows when a member changes in a way that breaks existing elements. */
  apiVersion: 1;
  /** The id of your extension. */
  extensionId: string;
  /** Who uses the app right now (it changes with a login or logout); null if nobody is logged in. A sharing link is a `LimitedGuest`. */
  user: { name: string, role: UserRoles } | null;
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
    /**
     * The path of one of your media routes (`mediaJsonResponse` or `mediaRawResponse`), for `getJson()` and `postJson()`.
     * It is `path`, then the media's path, then the `segments`, each segment encoded.
     * E.g. for the route `/info/:size/*mediaPath`: `getJson(api.mediaPath('/info/300', media))` calls `…/info/300/2024/trip/photo.jpg`.
     * @param path the part of the route before `*mediaPath`, with its params filled in, e.g. `'/info/300'`
     * @param media a media of the app (e.g. one of `items`) or its path relative to the media folder, e.g. `'2024/trip/photo.jpg'`
     * @param segments the params of the route after `*mediaPath`, one string each, e.g. `'index.m3u8'` for `/hls/*mediaPath/:file`
     * @returns the path, relative to your extension's routes
     */
    mediaPath(path: string, media: MediaDTO | string, ...segments: string[]): string;
    /**
     * The url of one of your media routes (`mediaJsonResponse` or `mediaRawResponse`), e.g. for an `<img src>` or `<video src>`.
     * It is `path`, then the media's path, then the `segments`, each segment encoded.
     * E.g. for the route `/hls/*mediaPath/:file`: `video.src = api.mediaUrl('/hls', media, 'index.m3u8')`.
     * @param path the part of the route before `*mediaPath`, with its params filled in, e.g. `'/hls'`
     * @param media a media of the app (e.g. one of `items`) or its path relative to the media folder, e.g. `'2024/trip/video.mp4'`
     * @param segments the params of the route after `*mediaPath`, one string each, e.g. `'index.m3u8'` for `/hls/*mediaPath/:file`
     * @returns the full url, with the app's base url
     */
    mediaUrl(path: string, media: MediaDTO | string, ...segments: string[]): string;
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
  /**
   * Hooks into the app's own steps in the browser, like `extension.events` on the server: `before` can change the input
   * or answer instead of the app (`event.stopPropagation = true`), `after` can change the output.
   * Add the handlers once, in the `onInit` of a client module: they stay until the page reloads.
   */
  events: ExtensionClientEvents;
}

/**
 * The steps of the app in the browser that extensions can hook into, see {@link ExtensionClientContext.events}.
 */
export interface ExtensionClientEvents {
  search: {
    /**
     * The suggestions that the search box shows at once while the user types: the app's search keywords that fit the typed word.
     * Add your own, e.g. the keyword of your search term (see `SearchManager.prepareQuery` of the server events):
     * ```ts
     * context.events.search.autoComplete.after(async ({input: [text], output}) =>
     *   text.current && 'similar:('.startsWith(text.current)
     *     ? [...output, {value: 'similar:(', queryHint: 'similar:(', notSearchable: true}]
     *     : output);
     * ```
     * The app adds the matches of the server (persons, folders, ...) later and sorts all of them: those that start with the typed word come first.
     * It runs on every key press and the suggestions wait for it, so answer fast. An error drops the suggestions.
     */
    autoComplete: IExtensionEvent<[text: ExtensionAutoCompleteInput], ExtensionAutoCompleteItem[]>;
  };
}

/**
 * What the search box asks suggestions for.
 */
export interface ExtensionAutoCompleteInput {
  /** The word that ends at the cursor, without the brackets before it, e.g. `sim`; '' after a space. */
  current: string;
  /** The word before it, e.g. `and`; '' if there is none. */
  prev: string;
}

/**
 * A suggestion of the search box.
 */
export interface ExtensionAutoCompleteItem extends IAutoCompleteItem {
  /** What replaces the typed word when the suggestion is picked; `value` is what the list shows. */
  queryHint: string;
  /** Picking it only fills in the text and doesn't search yet, e.g. for a keyword that still needs a value. */
  notSearchable?: boolean;
}

/**
 * A client module of an extension (see `extension.ui.addClientModule()`), like an Angular service: code without its own UI
 * that runs on every page. The default export of the file is a class that implements it. The app creates it once,
 * when the app starts (after the login), and calls `onInit`, e.g.
 * ```ts
 * export default class Hello implements ExtensionModule {
 *   onInit(context: ExtensionClientContext): void {
 *     console.log(`Hello ${context.user?.name}`);
 *   }
 * }
 * ```
 * Code that shows something is an {@link ExtensionElement}.
 */
export interface ExtensionModule {
  /**
   * Called once with the context of the extension. If it throws (or rejects), the module counts as failed.
   */
  onInit?(context: ExtensionClientContext): void | Promise<void>;
}

/**
 * What the app gives an element besides the shared context: where it is shown.
 */
export interface ExtensionElementEnvironment {
  /** The element's Shadow DOM: `template` and `styles` are already in it. */
  root: ShadowRoot;
}

/**
 * A client element of an extension (see `extension.ui.addClientElement()`), like an Angular component: it shows something,
 * e.g. the popup of an action (`action.element`). The default export of the file is a class that implements it.
 * The app loads it the first time it is needed and creates a new instance for every use: it adds an element named `tag`
 * to the page, puts `styles` and `template` into its Shadow DOM, then calls `onInit(context, environment)`,
 * `onChange(data)` with the data of a place whose data changes (a section), and `onDestroy()` when it removes it.
 * For an action's popup that submits a note:
 * ```ts
 * export default class NotePopup implements ExtensionElement<UIActionElementEnvironment<{note: string}>> {
 *   readonly tag = 'notes-note-popup';
 *   readonly template = '<input><button>Save</button>';
 *   readonly styles = new URL('./assets/note-popup.css', import.meta.url);
 *   onInit(context: ExtensionClientContext, ui: UIActionElementEnvironment<{note: string}>): void {
 *     ui.root.querySelector('button')!.onclick = () => ui.submit({note: ui.root.querySelector('input')!.value});
 *   }
 * }
 * ```
 * @typeParam E - what the place that shows the element gives once, to `onInit`: {@link UIActionElementEnvironment} in an action's popup,
 * {@link UIGallerySectionEnvironment}, {@link UIMediaSectionEnvironment} or {@link UIMediaContentEnvironment} in a section, {@link UIPageEnvironment} on a page
 * @typeParam D - what the place gives to `onChange`: nothing in a popup; {@link UIGallerySectionData} or {@link UIMediaSectionData}
 * in a section. A section's element can use {@link UIGallerySectionElement}, {@link UIMediaSectionElement} or {@link UIMediaContentElement}, which set both;
 * a page's element {@link UIPageElement}, with {@link UIPageData}.
 */
export interface ExtensionElement<E extends ExtensionElementEnvironment = ExtensionElementEnvironment, D = never> {
  /**
   * The name of the element in the page, e.g. for themes: a valid custom element name (lowercase, with a '-'),
   * unique across all extensions. Start it with your extension's name (not 'app-': the app's own elements use it).
   * The app doesn't define it as a custom element, and neither should you.
   */
  readonly tag: string;
  /**
   * Static markup of the element. Put user data into it in `onInit` with `textContent`, not into the template.
   */
  readonly template: string;
  /** CSS of the element: the CSS text, or the url of a file (declared with `addClientAssets`). It only applies inside the element. */
  readonly styles?: string | URL;
  /**
   * Called once per use, after the element is in the page. If it throws (or rejects), the element counts as failed.
   */
  onInit?(context: ExtensionClientContext, environment: E): void | Promise<void>;
  /**
   * Called with the data to show, in a place whose data changes (a section): first right after `onInit` is done,
   * then on the same instance with every new data, e.g. the next photo. Render the data here, not in `onInit`.
   * The calls never overlap: the next one comes once the previous one is done (also its promise), with the newest data
   * only, so a slow `onChange` skips what changed while it ran. A promise that never settles stops the updates of this element.
   * If it throws (or rejects), the element counts as failed and is removed; the next data creates it again.
   * An action's popup never calls it ({@link UIActionElementEnvironment}).
   */
  onChange?(data: D): void | Promise<void>;
  /** Called when the app removes the element, e.g. when the popup closes. */
  onDestroy?(): void;
}

/**
 * What the element of an action's popup gets, whatever the action works on. The popup closes when the app opens another page.
 * It doesn't change while the popup is open: the element's `onChange` is never called.
 * @typeParam D - what the element submits; the handler gets it as `data`
 */
interface UIActionElementEnvironmentBase<D> extends ExtensionElementEnvironment {
  /**
   * Runs the action's handler on the server with `data`, then the action's `after`, and closes the popup.
   * On an error the popup stays open and shows it, and the promise rejects with the server's message.
   */
  submit(data: D): Promise<void>;
  /** Closes the popup without running the action. */
  close(): void;
}

/**
 * What the element of a media action's popup gets besides the shared context.
 * @typeParam D - what the element submits; the handler gets it as `data`
 */
export interface UIActionElementEnvironment<D = unknown> extends UIActionElementEnvironmentBase<D> {
  /** The media the action runs on. Always a list: one item from a media tile, the lightbox or the info panel. */
  items: MediaDTO[];
}

/**
 * What the element of a gallery action's popup gets besides the shared context: the page it was opened on.
 * The element may also work in the browser only (e.g. with the extension's own routes through `context.api`)
 * and `close()` the popup without submitting.
 * @typeParam D - what the element submits; the handler gets it as `data`
 */
export interface UIGalleryActionElementEnvironment<D = unknown> extends UIActionElementEnvironmentBase<D> {
  /** The folder or search that is open, with its media, sub-folders and other files. */
  content: UIGallerySectionData;
}

/**
 * The body of the route that runs a media action: `POST <apiPath>/extension/<extensionId>/ui/action/<actionId>`.
 * The app sends it after a click (and the popup); extensions don't call the route themselves.
 */
export interface UIActionRequestBody {
  /**
   * The paths of the media to run the action on, relative to the media folder (e.g. '2024/trip/lake.jpg').
   * A list, so the same route serves every place a button can be: a media tile, the lightbox and the info panel send one item,
   * a later placement for several selected photos sends all of them in one request.
   * The server checks them as a whole (the request fails if the user may not see one of them),
   * then calls the handler once per item.
   */
  items: string[];
  /**
   * What the popup sent, the same for every item: the form's {@link UIFormData}, what the element submitted,
   * or `{}` without a popup. It comes from the browser: the handler must check it.
   */
  data: unknown;
}

/**
 * The body of the route that runs a gallery action: `POST <apiPath>/extension/<extensionId>/ui/action/<actionId>`.
 * The app sends it after a click (and the popup); extensions don't call the route themselves. One of `directory` and `searchQuery` is set.
 */
export interface UIGalleryActionRequestBody {
  /** The folder that is open, relative to the media folder with '/' separators; `''` on the start page. */
  directory?: string;
  /** The search that is open. */
  searchQuery?: SearchQueryDTO;
  /** What the popup sent, see {@link UIActionRequestBody.data}. */
  data: unknown;
}
