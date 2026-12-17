/* eslint-disable @typescript-eslint/no-inferrable-types */
import {ConfigPriority, LightBoxTitleTexts, MapProviders, NavigationLinkTypes, ScrollLabelModes, ScrollUpModes, ThemeModes} from '../Enums';
import {DirectoryGroupByTypes, DirectorySortByTypes, FaceSortByTypes, GroupByTypes, GroupingMethod, SortByTypes, SortingMethod} from '../../entities/SortingMethods';
import {UserRoles} from '../../entities/UserDTO';
import {ConfigProperty, SubConfigClass} from 'typeconfig/common';
import {SearchQueryDTO} from '../../entities/SearchQueryDTO';
import {DefaultsJobs} from '../../entities/job/JobDTO';
import {GridSizes} from '../../entities/GridSizes';
import {Utils} from '../../Utils';

declare let $localize: (s: TemplateStringsArray) => string;
if (typeof $localize === 'undefined') {
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  global.$localize = (s: TemplateStringsArray) => s[0];
}


export interface TAGS {
  client?: true,
  priority?: ConfigPriority,
  name?: string,
  // method syntax, so a callback can type c as the config class it is declared in
  relevant?(c: unknown): boolean,
  dockerSensitive?: boolean,
  hint?: string, // UI hint
  githubIssue?: number,
  secret?: boolean, // these config properties should never travel out of the server
  experimental?: boolean, // is it a beta feature?
  unit?: string, // Unit info to display on UI
  uiIcon?: string,
  uiType?: 'SearchQuery' | 'ThemeSelector' | 'SelectedThemeSettings' | 'SVGIconConfig', // Hint for the UI about the type
  uiOptions?: (string | number)[], //Hint for the UI about the recommended options
  uiAllowSpaces?: boolean
  uiOptional?: boolean; //makes the tag not "required"
  uiDisabled?(subConfig: unknown, config: ClientConfig): boolean
  uiWarning?(value: unknown): string | undefined // a warning about the current value, shown under the setting
  uiJob?: {
    job: string,
    hideProgress?: boolean,
    relevant?: (c: ClientConfig) => boolean,
    description?: string
  }[],
  uiResetNeeded?: {
    server?: boolean,
    db?: boolean
  }
}

@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class AutoCompleteItemsPerCategoryConfig {
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Maximum items`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Maximum number autocomplete items shown at once. If there is not enough items to reach this value, it takes up to double of the individual items.`
  })
  maxItems: number = 20;

  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Max photo items`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Maximum number autocomplete items shown per photo category.`
  })
  fileName: number = 2;

  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Max directory items`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Maximum number autocomplete items shown per directory category.`
  })
  directory: number = 2;

  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Max caption items`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Maximum number autocomplete items shown per caption category.`
  })
  caption: number = 3;

  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Max position items`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Maximum number autocomplete items shown per position category.`
  })
  position: number = 3;

  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Max faces items`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Maximum number autocomplete items shown per faces category.`
  })
  person: number = 5;

  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Max keyword items`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Maximum number autocomplete items shown per keyword category.`
  })
  keyword: number = 5;

  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Max title items`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Maximum number autocomplete items shown per title category.`
  })
  title: number = 3;
}

@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class AutoCompleteConfig {
  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`Enable Autocomplete`,
        priority: ConfigPriority.advanced
      },
    description: $localize`Show hints while typing search query.`
  })
  enabled: boolean = true;

  @ConfigProperty({
    type: AutoCompleteItemsPerCategoryConfig,
    tags:
      {
        name: $localize`Max items per category`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Maximum number autocomplete items shown per category.`
  })
  ItemsPerCategory: AutoCompleteItemsPerCategoryConfig = new AutoCompleteItemsPerCategoryConfig();

  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Cache timeout`,
        priority: ConfigPriority.underTheHood,
        unit: 'ms'
      },
    description: $localize`Autocomplete cache timeout. `
  })
  cacheTimeout: number = 1000 * 60 * 60;
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientSearchConfig {
  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`Enable`,
        priority: ConfigPriority.advanced
      },
    description: $localize`Enables searching.`
  })
  enabled: boolean = true;
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Cache timeout`,
        priority: ConfigPriority.underTheHood,
        unit: 'ms'
      },
    description: $localize`Search cache timeout.`
  })
  searchCacheTimeout: number = 1000 * 60 * 60;
  @ConfigProperty({
    type: AutoCompleteConfig,
    tags:
      {
        name: $localize`Autocomplete`,
        priority: ConfigPriority.advanced
      },
  })
  AutoComplete: AutoCompleteConfig = new AutoCompleteConfig();
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Maximum media result`,
        priority: ConfigPriority.advanced
      },
    description: $localize`Maximum number of photos and videos that are listed in one search result.`
  })
  maxMediaResult: number = 25000;
  @ConfigProperty({
    type: 'unsignedInt', tags:
      {
        name: $localize`Maximum directory result`,
        priority: ConfigPriority.advanced
      },
    description: $localize`Maximum number of directories that are listed in one search result.`
  })
  maxDirectoryResult: number = 200;
  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`List directories`,
        priority: ConfigPriority.advanced
      },
    description: $localize`Search returns also with directories, not just media.`
  })
  listDirectories: boolean = false;
  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`List metafiles`,
        priority: ConfigPriority.advanced
      },
    description: $localize`Search also returns with metafiles from directories that contain a media file of the matched search result.`,
  })
  listMetafiles: boolean = true;
}

// albums are shared by all users, so only logged-in users can list or edit them
// (typeconfig already rejects values that are not a role)
const isAlbumRole = (v: UserRoles): boolean => v >= UserRoles.User;

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientAlbumConfig {
  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`Enable`,
        priority: ConfigPriority.advanced
      }
  })
  enabled: boolean = true;


  @ConfigProperty({
    type: UserRoles, tags: {
      name: $localize`Albums listing right`,
      priority: ConfigPriority.underTheHood,
      uiOptions: [UserRoles.User, UserRoles.Admin, UserRoles.Developer],
      // the album routes read it when they are registered
      uiResetNeeded: {server: true}
    },
    constraint: {
      assert: isAlbumRole,
      assertReason: 'Album.readAccessMinRole should be at least User.',
      fallBackValue: UserRoles.User
    },
    description: $localize`Required minimum right to show the albums tab.`
  })
  readAccessMinRole: UserRoles = UserRoles.User;

  @ConfigProperty({
    type: UserRoles,
    tags: {
      name: $localize`Album editing right`,
      priority: ConfigPriority.underTheHood,
      githubIssue: 557,
      uiOptions: [UserRoles.User, UserRoles.Admin, UserRoles.Developer],
      // the album routes read it when they are registered
      uiResetNeeded: {server: true}
    },
    constraint: {
      assert: isAlbumRole,
      assertReason: 'Album.writeAccessMinRole should be at least User.',
      fallBackValue: UserRoles.Admin
    },
    description: $localize`Required minimum right to create and delete albums. Albums are visible to every user who can list them.`
  })
  writeAccessMinRole: UserRoles = UserRoles.Admin;
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientSharingConfig {
  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`Enable`,
        priority: ConfigPriority.advanced
      },
    description: $localize`Enables sharing.`,
  })
  enabled: boolean = true;
  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`Require password`,
        priority: ConfigPriority.advanced
      },
    description: $localize`Requires password protected sharing links.`,
  })
  passwordRequired: boolean = false;

  @ConfigProperty({
    type: 'unsignedInt', min: 8, max: 64,
    tags:
      {
        name: $localize`Sharing key length`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`The longer the keys are, the harder they are to guess. Changing this number won't invalidate existing sharing.`,
  })
  sharingKeyLength: number = 8;
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientRandomPhotoConfig {
  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`Enable`,
        priority: ConfigPriority.advanced
      },
    description: $localize`Enables random link generation.`,
  })
  enabled: boolean = true;
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class MapLayers {
  @ConfigProperty({
    type: 'string',
    tags:
      {
        priority: ConfigPriority.advanced
      },
    description: $localize`Name of a map layer.`,
  })
  name: string = 'street';
  @ConfigProperty({
    type: 'string',
    tags:
      {
        priority: ConfigPriority.advanced,
        hint: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
      },
    description: $localize`Url of a map layer.`,
  })
  url: string = '';
  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        priority: ConfigPriority.advanced,
      },
    description: $localize`Sets if the layer is dark (used as default in the dark mode).`,
  })
  darkLayer: boolean = false;
}


@SubConfigClass({tags: {client: true}, softReadonly: true})
export class SVGIconConfig {

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`SVG icon viewBox`,
      priority: ConfigPriority.advanced
    },
    description: $localize`SVG path viewBox. See: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/viewBox`,
  })
  viewBox: string = '0 0 512 512';
  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`SVG Items`,
      priority: ConfigPriority.advanced
    },
    description: $localize`Content elements (paths, circles, rects) of the SVG icon. Icons used on the map: fontawesome.com/icons.`,
  })
  items: string = '';

  constructor(viewBox: string = '0 0 512 512', items: string = '') {
    this.viewBox = viewBox;
    this.items = items;
  }
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class PathThemeConfig {


  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Color`,
      priority: ConfigPriority.advanced
    },
    description: $localize`Color of the path. Use any valid css colors.`,
  })
  color: string = '';
  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Dash pattern`,
      priority: ConfigPriority.advanced,
      uiOptions: ['', '4', '4 1', '4 8', '4 1 2', '0 4 0', '4 1 2 3'],
    },
    description: $localize`Dash pattern of the path. Represents the spacing and length of the dash. Read more about dash array at: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/stroke-dasharray.`,
  })
  dashArray: string = '';
  @ConfigProperty({
    type: SVGIconConfig,
    tags: {
      name: $localize`Svg Icon`,
      uiType: 'SVGIconConfig',
      priority: ConfigPriority.advanced
    },
    description: $localize`Set the icon of the map marker pin.`,
  })
  svgIcon: SVGIconConfig = new SVGIconConfig('', '');

  constructor(color: string = '', dashArray: string = '', svgIcon: SVGIconConfig = new SVGIconConfig('', '')) {
    this.color = color;
    this.dashArray = dashArray;
    this.svgIcon = svgIcon;
  }
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class MapPathGroupThemeConfig {


  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags: {
      name: $localize`Matchers`,
      priority: ConfigPriority.advanced
    },
    description: $localize`List of regex string to match the name of the path. Case insensitive. Empty list matches everything.`,
  })
  matchers: string[] = [];
  @ConfigProperty({
    type: PathThemeConfig,
    tags: {
      name: $localize`Path and icon theme`,
      priority: ConfigPriority.advanced
    },
    description: $localize`List of regex string to match the name of the path.`,
  })
  theme: PathThemeConfig = new PathThemeConfig();

  constructor(matchers: string[] = [], theme: PathThemeConfig = new PathThemeConfig()) {
    this.matchers = matchers;
    this.theme = theme;
  }
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class MapPathGroupConfig {


  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Name`,
      priority: ConfigPriority.advanced
    },
    description: $localize`Name of the marker and path group on the map.`,
  })
  name: string = '';
  @ConfigProperty({
    type: 'array',
    arrayType: MapPathGroupThemeConfig,
    tags: {
      name: $localize`Path themes`,
      priority: ConfigPriority.advanced
    },
    description: $localize`Matchers for a given map and path theme.`,
  })
  matchers: MapPathGroupThemeConfig[] = [];

  constructor(name: string = '', matchers: MapPathGroupThemeConfig[] = []) {
    this.name = name;
    this.matchers = matchers;
  }
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientMapConfig {
  @ConfigProperty<boolean, ClientConfig, TAGS>({
    type: 'boolean',
    onNewValue: (value, config) => {
      if (value === false && config) {
        config.MetaFile.gpx = false;
      }
    },
    tags: {
      priority: ConfigPriority.advanced,
      name: $localize`Enable`
    }
  })
  enabled: boolean = true;
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Image Markers`,
      priority: ConfigPriority.underTheHood
    },
    description: $localize`Map will use thumbnail images as markers instead of the default pin.`,
  })
  useImageMarkers: boolean = true;
  @ConfigProperty({
    type: MapProviders,
    tags: {
      name: $localize`Map Provider`,
      priority: ConfigPriority.advanced
    }
  })
  mapProvider: MapProviders = MapProviders.OpenStreetMap;
  @ConfigProperty({
    type: 'string',
    tags:
      {
        name: $localize`Mapbox access token`,
        relevant: (c: ClientMapConfig) => c.mapProvider === MapProviders.Mapbox,
        priority: ConfigPriority.advanced
      },
    description: $localize`MapBox needs an access token to work, create one at https://www.mapbox.com.`,
  })
  mapboxAccessToken: string = '';
  @ConfigProperty({
    type: 'array',
    arrayType: MapLayers,
    description: $localize`The map module will use these urls to fetch the map tiles.`,
    tags: {
      relevant: (c: ClientMapConfig) => c.mapProvider === MapProviders.Custom,
      name: $localize`Custom Layers`,
      priority: ConfigPriority.advanced
    }

  })
  customLayers: MapLayers[] = [new MapLayers()];

  @ConfigProperty({
    type: 'unsignedInt',
    tags: {
      name: $localize`Max Preview Markers`,
      priority: ConfigPriority.underTheHood
    },
    description: $localize`Maximum number of markers to be shown on the map preview on the gallery page.`,
  })
  maxPreviewMarkers: number = 50;


  @ConfigProperty({
    type: 'array',
    arrayType: MapPathGroupConfig,
    tags: {
      name: $localize`Path theme groups`,
      githubIssue: 647,
      priority: ConfigPriority.underTheHood
    },
    description: $localize`Markers are grouped and themed by these settings`,
  })
  MapPathGroupConfig: MapPathGroupConfig[] = [
    new MapPathGroupConfig('Transportation',
      [new MapPathGroupThemeConfig(
        ['flight', 'flying'],
        new PathThemeConfig('var(--bs-orange)',
          '4 8',
          new SVGIconConfig('0 0 567 512', '<path d="M482.3 192c34.2 0 93.7 29 93.7 64c0 36-59.5 64-93.7 64l-116.6 0L265.2 495.9c-5.7 10-16.3 16.1-27.8 16.1l-56.2 0c-10.6 0-18.3-10.2-15.4-20.4l49-171.6L112 320 68.8 377.6c-3 4-7.8 6.4-12.8 6.4l-42 0c-7.8 0-14-6.3-14-14c0-1.3 .2-2.6 .5-3.9L32 256 .5 145.9c-.4-1.3-.5-2.6-.5-3.9c0-7.8 6.3-14 14-14l42 0c5 0 9.8 2.4 12.8 6.4L112 192l102.9 0-49-171.6C162.9 10.2 170.6 0 181.2 0l56.2 0c11.5 0 22.1 6.2 27.8 16.1L365.7 192l116.6 0z"/>')
        )
      ), new MapPathGroupThemeConfig(
        ['drive', 'driving'],
        new PathThemeConfig('var(--bs-orange)',
          '4 8',
          new SVGIconConfig('0 0 640 512', '<path d="M171.3 96H224v96H111.3l30.4-75.9C146.5 104 158.2 96 171.3 96zM272 192V96h81.2c9.7 0 18.9 4.4 25 12l67.2 84H272zm256.2 1L428.2 68c-18.2-22.8-45.8-36-75-36H171.3c-39.3 0-74.6 23.9-89.1 60.3L40.6 196.4C16.8 205.8 0 228.9 0 256V368c0 17.7 14.3 32 32 32H65.3c7.6 45.4 47.1 80 94.7 80s87.1-34.6 94.7-80H385.3c7.6 45.4 47.1 80 94.7 80s87.1-34.6 94.7-80H608c17.7 0 32-14.3 32-32V320c0-65.2-48.8-119-111.8-127zM434.7 368a48 48 0 1 1 90.5 32 48 48 0 1 1 -90.5-32zM160 336a48 48 0 1 1 0 96 48 48 0 1 1 0-96z"/>')
        )
      ), new MapPathGroupThemeConfig(
        ['ship', 'sailing', 'cruise'],
        new PathThemeConfig('var(--bs-orange)',
          '4 8',
          new SVGIconConfig('0 0 576 512', '<path d="M256 16c0-7 4.5-13.2 11.2-15.3s13.9 .4 17.9 6.1l224 320c3.4 4.9 3.8 11.3 1.1 16.6s-8.2 8.6-14.2 8.6H272c-8.8 0-16-7.2-16-16V16zM212.1 96.5c7 1.9 11.9 8.2 11.9 15.5V336c0 8.8-7.2 16-16 16H80c-5.7 0-11-3-13.8-8s-2.9-11-.1-16l128-224c3.6-6.3 11-9.4 18-7.5zM5.7 404.3C2.8 394.1 10.5 384 21.1 384H554.9c10.6 0 18.3 10.1 15.4 20.3l-4 14.3C550.7 473.9 500.4 512 443 512H133C75.6 512 25.3 473.9 9.7 418.7l-4-14.3z"/>')
        )
      )]),
    new MapPathGroupConfig('Sport',
      [new MapPathGroupThemeConfig(
        ['(\b|_|-)run'],
        new PathThemeConfig('var(--bs-primary)',
          '',
          new SVGIconConfig('0 0 417 512', '<path d="M320 48a48 48 0 1 0 -96 0 48 48 0 1 0 96 0zM125.7 175.5c9.9-9.9 23.4-15.5 37.5-15.5c1.9 0 3.8 .1 5.6 .3L137.6 254c-9.3 28 1.7 58.8 26.8 74.5l86.2 53.9-25.4 88.8c-4.9 17 5 34.7 22 39.6s34.7-5 39.6-22l28.7-100.4c5.9-20.6-2.6-42.6-20.7-53.9L238 299l30.9-82.4 5.1 12.3C289 264.7 323.9 288 362.7 288H384c17.7 0 32-14.3 32-32s-14.3-32-32-32H362.7c-12.9 0-24.6-7.8-29.5-19.7l-6.3-15c-14.6-35.1-44.1-61.9-80.5-73.1l-48.7-15c-11.1-3.4-22.7-5.2-34.4-5.2c-31 0-60.8 12.3-82.7 34.3L57.4 153.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0l23.1-23.1zM91.2 352H32c-17.7 0-32 14.3-32 32s14.3 32 32 32h69.6c19 0 36.2-11.2 43.9-28.5L157 361.6l-9.5-6c-17.5-10.9-30.5-26.8-37.9-44.9L91.2 352z"/>')
        )
      ), new MapPathGroupThemeConfig(
        ['(\b|_|-)walk'],
        new PathThemeConfig('var(--bs-primary)',
          '',
          new SVGIconConfig('0 0 320 512', '<path d="M160 48a48 48 0 1 1 96 0 48 48 0 1 1 -96 0zM126.5 199.3c-1 .4-1.9 .8-2.9 1.2l-8 3.5c-16.4 7.3-29 21.2-34.7 38.2l-2.6 7.8c-5.6 16.8-23.7 25.8-40.5 20.2s-25.8-23.7-20.2-40.5l2.6-7.8c11.4-34.1 36.6-61.9 69.4-76.5l8-3.5c20.8-9.2 43.3-14 66.1-14c44.6 0 84.8 26.8 101.9 67.9L281 232.7l21.4 10.7c15.8 7.9 22.2 27.1 14.3 42.9s-27.1 22.2-42.9 14.3L247 287.3c-10.3-5.2-18.4-13.8-22.8-24.5l-9.6-23-19.3 65.5 49.5 54c5.4 5.9 9.2 13 11.2 20.8l23 92.1c4.3 17.1-6.1 34.5-23.3 38.8s-34.5-6.1-38.8-23.3l-22-88.1-70.7-77.1c-14.8-16.1-20.3-38.6-14.7-59.7l16.9-63.5zM68.7 398l25-62.4c2.1 3 4.5 5.8 7 8.6l40.7 44.4-14.5 36.2c-2.4 6-6 11.5-10.6 16.1L54.6 502.6c-12.5 12.5-32.8 12.5-45.3 0s-12.5-32.8 0-45.3L68.7 398z"/>')
        )
      ), new MapPathGroupThemeConfig(
        ['(\b|_|-)hike', '(\b|_|-)hiking'],
        new PathThemeConfig('var(--bs-primary)',
          '',
          new SVGIconConfig('0 0 384 512', '<path d="M192 48a48 48 0 1 1 96 0 48 48 0 1 1 -96 0zm51.3 182.7L224.2 307l49.7 49.7c9 9 14.1 21.2 14.1 33.9V480c0 17.7-14.3 32-32 32s-32-14.3-32-32V397.3l-73.9-73.9c-15.8-15.8-22.2-38.6-16.9-60.3l20.4-84c8.3-34.1 42.7-54.9 76.7-46.4c19 4.8 35.6 16.4 46.4 32.7L305.1 208H336V184c0-13.3 10.7-24 24-24s24 10.7 24 24v55.8c0 .1 0 .2 0 .2s0 .2 0 .2V488c0 13.3-10.7 24-24 24s-24-10.7-24-24V272H296.6c-16 0-31-8-39.9-21.4l-13.3-20zM81.1 471.9L117.3 334c3 4.2 6.4 8.2 10.1 11.9l41.9 41.9L142.9 488.1c-4.5 17.1-22 27.3-39.1 22.8s-27.3-22-22.8-39.1zm55.5-346L101.4 266.5c-3 12.1-14.9 19.9-27.2 17.9l-47.9-8c-14-2.3-22.9-16.3-19.2-30L31.9 155c9.5-34.8 41.1-59 77.2-59h4.2c15.6 0 27.1 14.7 23.3 29.8z"/>')
        )
      ), new MapPathGroupThemeConfig(
        ['(\b|_|-)bike', '(\b|_|-)biking', '(\b|_|-)cycling'],
        new PathThemeConfig('var(--bs-primary)',
          '',
          new SVGIconConfig('0 0 640 512', '<path d="M400 96a48 48 0 1 0 0-96 48 48 0 1 0 0 96zm27.2 64l-61.8-48.8c-17.3-13.6-41.7-13.8-59.1-.3l-83.1 64.2c-30.7 23.8-28.5 70.8 4.3 91.6L288 305.1V416c0 17.7 14.3 32 32 32s32-14.3 32-32V288c0-10.7-5.3-20.7-14.2-26.6L295 232.9l60.3-48.5L396 217c5.7 4.5 12.7 7 20 7h64c17.7 0 32-14.3 32-32s-14.3-32-32-32H427.2zM56 384a72 72 0 1 1 144 0A72 72 0 1 1 56 384zm200 0A128 128 0 1 0 0 384a128 128 0 1 0 256 0zm184 0a72 72 0 1 1 144 0 72 72 0 1 1 -144 0zm200 0a128 128 0 1 0 -256 0 128 128 0 1 0 256 0z"/>')
        )
      ), new MapPathGroupThemeConfig(
        ['(\b|_|-)skiing', '(\b|_|-)ski'],
        new PathThemeConfig('var(--bs-primary)',
          '',
          new SVGIconConfig('0 0 512 512', '<path d="M380.7 48a48 48 0 1 1 96 0 48 48 0 1 1 -96 0zM2.7 268.9c6.1-11.8 20.6-16.3 32.4-10.2L232.7 361.3l46.2-69.2-75.1-75.1c-14.6-14.6-20.4-33.9-18.4-52.1l108.8 52 39.3 39.3c16.2 16.2 18.7 41.5 6 60.6L289.8 391l128.7 66.8c13.6 7.1 29.8 7.2 43.6 .3l15.2-7.6c11.9-5.9 26.3-1.1 32.2 10.7s1.1 26.3-10.7 32.2l-15.2 7.6c-27.5 13.7-59.9 13.5-87.2-.7L12.9 301.3C1.2 295.2-3.4 280.7 2.7 268.9zM118.9 65.6L137 74.2l8.7-17.4c4-7.9 13.6-11.1 21.5-7.2s11.1 13.6 7.2 21.5l-8.5 16.9 54.7 26.2c1.5-.7 3.1-1.4 4.7-2.1l83.4-33.4c34.2-13.7 72.8 4.2 84.5 39.2l17.1 51.2 52.1 26.1c15.8 7.9 22.2 27.1 14.3 42.9s-27.1 22.2-42.9 14.3l-58.1-29c-11.4-5.7-20-15.7-24.1-27.8l-5.8-17.3-27.3 12.1-6.8 3-6.7-3.2L151.5 116.7l-9.2 18.4c-4 7.9-13.6 11.1-21.5 7.2s-11.1-13.6-7.2-21.5l9-18-17.6-8.4c-8-3.8-11.3-13.4-7.5-21.3s13.4-11.3 21.3-7.5z"/>')
        )
      )]),
    new MapPathGroupConfig('Other paths',
      [new MapPathGroupThemeConfig(
        [], // Match all
        new PathThemeConfig('var(--bs-secondary)')
      )])
  ];
  @ConfigProperty({
    type: 'positiveFloat',
    tags: {
      name: $localize`Bend long path trigger`,
      priority: ConfigPriority.underTheHood
    },
    description: $localize`Map will bend the path if two points are this far apart (in degrees). This is intended to bend flights if only the start and the end points are given.`,
  })
  bendLongPathsTrigger: number = 0.5;
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class NavigationLinkConfig {
  @ConfigProperty({
    type: NavigationLinkTypes,
    tags: {
      name: $localize`Type`,
      priority: ConfigPriority.advanced
    }
  })
  type: NavigationLinkTypes = NavigationLinkTypes.gallery;
  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Name`,
      priority: ConfigPriority.advanced
    }
  })
  name?: string;
  @ConfigProperty({
    type: 'object',
    tags: {
      name: $localize`SearchQuery`,
      priority: ConfigPriority.advanced,
      uiType: 'SearchQuery',
      relevant: (c: NavigationLinkConfig) => c.type === NavigationLinkTypes.search
    }
  })
  SearchQuery?: SearchQueryDTO;
  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Url`,
      priority: ConfigPriority.advanced,
      relevant: (c: NavigationLinkConfig) => c.type === NavigationLinkTypes.url
    }
  })
  url?: string;
  // an extensionPage link: the page may be missing (e.g. the extension is off), the link stays valid
  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Extension`,
      priority: ConfigPriority.advanced,
      githubIssue: 1318,
      relevant: (c: NavigationLinkConfig) => c.type === NavigationLinkTypes.extensionPage
    }
  })
  extensionId?: string;
  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Page`,
      priority: ConfigPriority.advanced,
      githubIssue: 1318,
      relevant: (c: NavigationLinkConfig) => c.type === NavigationLinkTypes.extensionPage
    }
  })
  extensionPageId?: string;

  constructor(type: NavigationLinkTypes = NavigationLinkTypes.gallery,
              name?: string, SearchQuery?: SearchQueryDTO, url?: string,
              extensionId?: string, extensionPageId?: string) {

    this.type = type;
    this.name = name;
    this.SearchQuery = SearchQuery;
    this.url = url;
    this.extensionId = extensionId;
    this.extensionPageId = extensionPageId;
  }
}


@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class ClientSortingConfig implements SortingMethod {
  @ConfigProperty({
    type: SortByTypes,
    tags: {
      name: $localize`Method`,
    },
  })
  method: SortingMethod['method'] = SortByTypes.Date;
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Ascending`,
    },
  })
  ascending: boolean = true;

  constructor(method: SortingMethod['method'] = SortByTypes.Date, ascending: boolean = true) {
    this.method = method;
    this.ascending = ascending;
  }
}


@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class ClientFaceSortingConfig implements SortingMethod {
  @ConfigProperty({
    type: FaceSortByTypes,
    tags: {
      name: $localize`Method`,
    },
  })
  method: number = FaceSortByTypes.PersonCount;
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Ascending`,
    },
  })
  ascending: boolean = true;

  constructor(method: number = FaceSortByTypes.PersonCount, ascending: boolean = true) {
    this.method = method;
    this.ascending = ascending;
  }
}


@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class ClientGroupingConfig implements GroupingMethod {
  @ConfigProperty({
    type: GroupByTypes,
    tags: {
      name: $localize`Method`,
    },
  })
  method: number = GroupByTypes.Date;
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Ascending`,
    },
  })
  ascending: boolean = true;

  constructor(method: number = GroupByTypes.Date, ascending: boolean = true) {
    this.method = method;
    this.ascending = ascending;
  }
}


// the sorting of a directory: all its media are in the same directory, so no sorting by directory
@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class ClientDirectorySortingConfig implements SortingMethod {
  @ConfigProperty({
    type: DirectorySortByTypes,
    tags: {
      name: $localize`Method`,
    },
  })
  method: SortingMethod['method'] = SortByTypes.Date;
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Ascending`,
    },
  })
  ascending: boolean = true;

  constructor(method: SortingMethod['method'] = SortByTypes.Date, ascending: boolean = true) {
    this.method = method;
    this.ascending = ascending;
  }
}


// the grouping of a directory: all its media are in the same directory, so no grouping by directory
@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class ClientDirectoryGroupingConfig implements GroupingMethod {
  @ConfigProperty({
    type: DirectoryGroupByTypes,
    tags: {
      name: $localize`Method`,
    },
  })
  method: number = GroupByTypes.Date;
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Ascending`,
    },
  })
  ascending: boolean = true;

  constructor(method: number = GroupByTypes.Date, ascending: boolean = true) {
    this.method = method;
    this.ascending = ascending;
  }
}


@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class NavBarSortingAndGroupingConfig {

  @ConfigProperty({
    type: ClientDirectorySortingConfig,
    tags: {
      name: $localize`Default sorting`,
      priority: ConfigPriority.advanced,
    },
    description: $localize`Default sorting method for photo and video in a directory results.`
  })
  defaultPhotoSortingMethod: ClientDirectorySortingConfig = new ClientDirectorySortingConfig(SortByTypes.Date, true);

  @ConfigProperty({
    type: ClientSortingConfig,
    tags: {
      name: $localize`Default search sorting`,
      priority: ConfigPriority.advanced,
    },
    description: $localize`Default sorting method for photo and video in a search results.`
  })
  defaultSearchSortingMethod: ClientSortingConfig = new ClientSortingConfig(SortByTypes.Date, false);

  @ConfigProperty({
    type: ClientDirectoryGroupingConfig,
    tags: {
      name: $localize`Default grouping`,
      githubIssue: 706,
      priority: ConfigPriority.advanced,
    },
    description: $localize`Default grouping method for photo and video in a directory results.`
  })
  defaultPhotoGroupingMethod: ClientDirectoryGroupingConfig = new ClientDirectoryGroupingConfig(GroupByTypes.Date, true);

  @ConfigProperty({
    type: ClientGroupingConfig,
    tags: {
      name: $localize`Default search grouping`,
      githubIssue: 706,
      priority: ConfigPriority.advanced,
    },
    description: $localize`Default grouping method for photo and video in a search results.`
  })
  defaultSearchGroupingMethod: ClientGroupingConfig = new ClientGroupingConfig(GroupByTypes.Date, false);

}

@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class NavBarConfig {
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Download Zip`,
      priority: ConfigPriority.advanced,
      githubIssue: 52
    },
    description: $localize`Enable zipped download of the listed directory or search results.`
  })
  enableDownloadZip: boolean = true;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Directory flattening`,
      priority: ConfigPriority.advanced,
      experimental: true,
      githubIssue: 174
    },
    description: $localize`Adds a button to flatten the file structure, by listing the content of all subdirectories. (Won't work if the gallery has multiple folders with the same path.)`
  })
  enableDirectoryFlattening: boolean = false;

  @ConfigProperty({
    type: GridSizes,
    tags: {
      name: $localize`Default grid size`,
      githubIssue: 716,
      priority: ConfigPriority.advanced,
    },
    description: $localize`Default grid size that is used to render photos and videos.`
  })
  defaultGidSize: GridSizes = GridSizes.medium;


  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Show item count`,
      priority: ConfigPriority.underTheHood
    },
    description: $localize`Shows the number photos and videos on the navigation bar.`,
  })
  showItemCount: boolean = true;

  @ConfigProperty({
    type: 'array',
    arrayType: NavigationLinkConfig,
    tags: {
      name: $localize`Links`,
      priority: ConfigPriority.advanced,
      githubIssue: 174
    },
    description: $localize`Visible links in the top menu.`
  })
  links: NavigationLinkConfig[] = [
    new NavigationLinkConfig(NavigationLinkTypes.gallery),
    new NavigationLinkConfig(NavigationLinkTypes.albums),
    new NavigationLinkConfig(NavigationLinkTypes.faces),
  ];
  @ConfigProperty({
    tags: {
      name: $localize`Navbar show delay`,
      priority: ConfigPriority.underTheHood
    },
    type: 'positiveFloat',
    description: $localize`Ratio of the page height, you need to scroll to show the navigation bar.`,
  })
  NavbarShowDelay: number = 0.30;
  @ConfigProperty({
    tags: {
      name: $localize`Navbar hide delay`,
      priority: ConfigPriority.underTheHood
    },
    type: 'positiveFloat',
    description: $localize`Ratio of the page height, you need to scroll to hide the navigation bar.`,
  })
  NavbarHideDelay: number = 0.15;

  @ConfigProperty({
    tags: {
      name: $localize`Show scroll up button`,
      priority: ConfigPriority.underTheHood
    },
    type: ScrollUpModes,
    description: $localize`Set when the floating scroll-up button should be visible.`,
  })
  showScrollUpButton: ScrollUpModes = ScrollUpModes.mobileOnly;

  @ConfigProperty({
    tags: {
      name: $localize`Show scroll label`,
      priority: ConfigPriority.underTheHood
    },
    type: ScrollLabelModes,
    description: $localize`Set when the label (e.g.: month and year) of the first visible photo should be shown next to the scrollbar while scrolling. Date: only if the photos are ordered by date. Always: for every order except random.`,
  })
  showScrollLabel: ScrollLabelModes = ScrollLabelModes.always;


  @ConfigProperty({
    type: NavBarSortingAndGroupingConfig,
    tags: {
      name: $localize`Sorting and grouping`,
      priority: ConfigPriority.advanced,
    },
  })
  SortingGrouping: NavBarSortingAndGroupingConfig = new NavBarSortingAndGroupingConfig();

}


@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class ClientLightboxTitleConfig {

  @ConfigProperty({
    type: 'array',
    arrayType: LightBoxTitleTexts,
    tags: {
      name: $localize`Top left titles`,
      priority: ConfigPriority.advanced
    },
  })
  topLeftTitle: LightBoxTitleTexts[] = [LightBoxTitleTexts.title];

  @ConfigProperty({
    type: 'array',
    arrayType: LightBoxTitleTexts,
    tags: {
      name: $localize`Top left subtitles`,
      priority: ConfigPriority.advanced
    },
  })
  topLeftSubtitle: LightBoxTitleTexts[] = [LightBoxTitleTexts.caption];

  @ConfigProperty({
    type: 'array',
    arrayType: LightBoxTitleTexts,
    tags: {
      name: $localize`Bottom left titles`,
      priority: ConfigPriority.advanced
    },
  })
  bottomLeftTitle: LightBoxTitleTexts[] = [LightBoxTitleTexts.date, LightBoxTitleTexts.location];

  @ConfigProperty({
    type: 'array',
    arrayType: LightBoxTitleTexts,
    tags: {
      name: $localize`Bottom left subtitles`,
      priority: ConfigPriority.advanced
    },
  })
  bottomLeftSubtitle: LightBoxTitleTexts[] = [LightBoxTitleTexts.persons];
}

@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class AutoUpdateConfig {
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Enable auto update`,
      priority: ConfigPriority.advanced,
      experimental: true,
    },
    description: $localize`Enable auto polling for new photos and videos in the gallery.`
  })
  enable: boolean = false;

  @ConfigProperty({
    type: 'float',
    tags: {
      name: $localize`Interval`,
      priority: ConfigPriority.advanced,
      githubIssue: 1062,
      unit: 's'
    },
    description: $localize`Frequency of the auto polling in seconds.`
  })
  interval: number = 60;
}

@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class ClientLightboxConfig {

  @ConfigProperty({
    type: 'float',
    tags: {
      name: $localize`Default slideshow speed`,
      priority: ConfigPriority.underTheHood,
      githubIssue: 570,
      unit: 's'
    },
    description: $localize`Default time interval for displaying a photo in the slide show.`
  })
  slideshowSpeed: number = 5;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Always show captions`,
      priority: ConfigPriority.underTheHood,
    },
    description: $localize`If enabled, lightbox will always show caption by default, not only on hover.`
  })
  captionAlwaysOn: boolean = false;
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Always show faces`,
      priority: ConfigPriority.underTheHood,
    },
    description: $localize`If enabled, lightbox will always show faces by default, not only on hover.`
  })
  facesAlwaysOn: boolean = false;
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Loop Videos`,
      priority: ConfigPriority.underTheHood,
    },
    description: $localize`If enabled, lightbox will loop videos by default.`
  })
  loopVideos: boolean = false;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Loop Slideshow`,
      priority: ConfigPriority.underTheHood,
    },
    description: $localize`If enabled, the lightbox starts over from the first photo after the last one, and going back from the first photo jumps to the last one.`
  })
  loopSlideshow: boolean = true;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Load full resolution image on zoom.`,
      priority: ConfigPriority.advanced
    },
    description: $localize`Enables loading the full resolution image on zoom in the lightbox (preview).`,
  })
  loadFullImageOnZoom: boolean = true;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Load full image if previews are too small`,
      priority: ConfigPriority.advanced
    },
    description: $localize`When enabled, the lightbox will load the full resolution image if all available preview thumbnails are too small for the current view.`,
  })
  loadFullImageIfPreviewTooSmall: boolean = true;

  @ConfigProperty({
    type: ClientLightboxTitleConfig,
    tags: {
      name: $localize`Titles`,
      priority: ConfigPriority.advanced,
      githubIssue: 801,
    },
    description: $localize`Set these to customize the text (caption, location, etc.) in the lightbox that are always visible over the photo (not in the info panel).`
  })
  Titles: ClientLightboxTitleConfig = new ClientLightboxTitleConfig();
}

@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class ThemeConfig {

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Name`,
    },
    description: $localize`Name of the theme`
  })
  name: string | undefined;
  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Theme`,
    },
    description: $localize`Adds these css settings as it is to the end of the body tag of the page.`
  })
  theme: string | undefined;

  constructor(name?: string, theme?: string) {
    this.name = name;
    this.theme = theme;
  }
}

@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class ThemesConfig {

  /**
   * The themes that ship with the app. applyBuiltInThemes() puts them into availableThemes on every config load and
   * settings save, so they can't be deleted or changed and get the fixes of new releases; the settings page shows them read-only.
   */
  static readonly BUILT_IN_THEMES: readonly { name: string, theme: string }[] = [
    {
      name: 'classic',
      theme:
        ':root nav.navbar {\n' +
        '--bs-navbar-color: rgba(255, 255, 255, 0.55);\n' +
        '--bs-navbar-hover-color: rgba(255, 255, 255, 0.75);\n' +
        '--bs-navbar-disabled-color: rgba(255, 255, 255, 0.25);\n' +
        '--bs-navbar-active-color: #fff;\n' +
        '--bs-navbar-brand-color: #fff;\n' +
        '--bs-navbar-brand-hover-color: #fff;\n' +
        '--bs-bg-opacity: 1;\n' +
        'background-color: rgba(var(--bs-dark-rgb), var(--bs-bg-opacity)) !important;\n' +
        '}'
    },
    {
      name: 'modern',
      theme:
        '/* light: a white page; darker borders and loading tiles than in Bootstrap */\n' +
        'html:not([data-bs-theme=dark]) {\n' +
        '  --bs-border-color: #d4d4d8;\n' +
        '  --item-background: #e4e4e7;\n' +
        '}\n' +
        '/* a switch that is off: a darker knob and border than in Bootstrap */\n' +
        'html:not([data-bs-theme=dark]) .form-switch .form-check-input:not(:checked):not(:focus) {\n' +
        '  border-color: #a1a1aa;\n' +
        '  --bs-form-switch-bg: url("data:image/svg+xml,%3csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'-4 -4 8 8\'%3e%3ccircle r=\'3\' fill=\'rgba%280, 0, 0, 0.55%29\'/%3e%3c/svg%3e");\n' +
        '}\n' +
        '[data-bs-theme=dark] .form-switch .form-check-input:not(:checked):not(:focus) {\n' +
        '  border-color: #71717a;\n' +
        '  --bs-form-switch-bg: url("data:image/svg+xml,%3csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'-4 -4 8 8\'%3e%3ccircle r=\'3\' fill=\'rgba%28255, 255, 255, 0.6%29\'/%3e%3c/svg%3e");\n' +
        '}\n' +
        '/* navbar links (e.g. Share): darker than the 65% of Bootstrap */\n' +
        '.navbar {\n' +
        '  --bs-navbar-color: rgba(var(--bs-emphasis-color-rgb), .8);\n' +
        '}\n' +
        '[data-bs-theme=dark] {\n' +
        '  --bs-body-bg: #18181b;\n' +
        '  --bs-body-bg-rgb: 24, 24, 27;\n' +
        '  --bs-secondary-bg: #27272a;\n' +
        '  --bs-secondary-bg-rgb: 39, 39, 42;\n' +
        '  --bs-tertiary-bg: #1f1f23;\n' +
        '  --bs-tertiary-bg-rgb: 31, 31, 35;\n' +
        '  --item-background: #2a2a2e;\n' +
        '}\n' +
        ':root {\n' +
        '  accent-color: var(--bs-primary);\n' +
        '  --item-border: 0;\n' +
        '  --item-radius: .5rem;\n' +
        '  --item-hover-scale: 100%;\n' +
        '  --overlay-background: linear-gradient(transparent, rgba(0, 0, 0, .65));\n' +
        '  --overlay-hover-background: linear-gradient(transparent, rgba(0, 0, 0, .85));\n' +
        '  --overlay-text-shadow: 0 1px 2px rgba(0, 0, 0, .6);\n' +
        '  --overlay-font-size: .875rem;\n' +
        '  --overlay-button-background: rgba(0, 0, 0, .35);\n' +
        '  --overlay-button-hover-background: rgba(0, 0, 0, .6);\n' +
        '  --lightbox-title-background: transparent;\n' +
        '  --lightbox-title-opacity: .9;\n' +
        '  --lightbox-title-text-shadow: 0 1px 3px rgba(0, 0, 0, .8);\n' +
        '  --popover-border: 1px solid var(--bs-border-color);\n' +
        '  --popover-shadow: 0 1px 2px rgba(0, 0, 0, .12), 0 8px 24px rgba(0, 0, 0, .18);\n' +
        '  --separator-color: var(--bs-border-color);\n' +
        '  --transition-easing: cubic-bezier(.2, .8, .2, 1);\n' +
        '}\n' +
        '@media (prefers-reduced-motion: no-preference) {\n' +
        '  :root {\n' +
        '    --item-hover-image-scale: 104%;\n' +
        '    --fade-in-duration: .3s;\n' +
        '  }\n' +
        '}'
    }];

  static isBuiltInTheme(name: string | undefined): boolean {
    return ThemesConfig.BUILT_IN_THEMES.some(th => th.name === name);
  }

  /**
   * Puts the built-in themes (unchanged, first) into availableThemes, keeping the custom ones after them.
   */
  static applyBuiltInThemes(themes: ThemesConfig): void {
    const custom = (themes.availableThemes || []).filter(th => !ThemesConfig.isBuiltInTheme(th.name))
      .map(th => new ThemeConfig(th.name, th.theme));
    themes.availableThemes = [...ThemesConfig.BUILT_IN_THEMES.map(th => new ThemeConfig(th.name, th.theme)), ...custom];
  }

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Enable`,
      githubIssue: 642
    },
    description: $localize`Enable themes and color modes.`
  })
  enabled: boolean = true;

  @ConfigProperty({
    type: ThemeModes,
    tags: {
      name: $localize`Default theme mode`,
      uiDisabled: (sb: ThemesConfig) => !sb.enabled,
    },
    description: $localize`Sets the default theme mode that is used for the application.`
  })
  defaultMode: ThemeModes = ThemeModes.auto;

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Selected theme`,
      uiDisabled: (sb: ThemesConfig) => !sb.enabled,
      uiType: 'ThemeSelector'
    },
    description: $localize`Selected theme to use on the site.`
  })
  selectedTheme: string = 'modern';

  @ConfigProperty({
    type: 'array',
    arrayType: ThemeConfig,
    tags: {
      name: $localize`Selected theme CSS`, //this is a 'hack' to the UI settings. UI will only show the selected setting's CSS
      uiDisabled: (sb: ThemesConfig) => !sb.enabled,
      relevant: (c: ThemesConfig) => c.selectedTheme !== 'default',
    },
    description: $localize`Adds these CSS settings as it is to the end of the body tag of the page.`
  })
  availableThemes: ThemeConfig[] = ThemesConfig.BUILT_IN_THEMES.map(th => new ThemeConfig(th.name, th.theme));
}


@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class ClientGalleryConfig {
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Cache`,
      priority: ConfigPriority.underTheHood,
    },
    description: $localize`Caches directory contents and search results for better performance.`
  })
  enableCache: boolean = true;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Sort directories by date`,
      priority: ConfigPriority.advanced,
    },
    description: $localize`If enabled, directories will be sorted by date, like photos, otherwise by name. Directory date is the last modification time of that directory not the creation date of the oldest photo.`
  })
  enableDirectorySortingByDate: boolean = false;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Ignore timestamp offsets (use local time)`,
      priority: ConfigPriority.advanced,
    },
    description: $localize`If enabled, timestamp offsets are ignored, meaning that the local times of pictures are used for searching, sorting and grouping. If disabled, global time is used and pictures with no timestamp are assumed to be in UTC (offset +00:00).`
  })
    //DEVELOPER NOTE: The Database model stores the timestamp (creationDate) as milliseconds since 1970-01-01 UTC (global time). And stores and offset (creationDateOffset) as minutes.
    //Ignoring the timestamp for the user is the opposite for the database. If the user wants to ignore the offset, we have to add the offset to the creationDate to give the user the right experience.
  ignoreTimestampOffset: boolean = true;


  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`On scroll thumbnail prioritising`,
      priority: ConfigPriority.underTheHood,
    },
    description: $localize`Those thumbnails will be rendered first that are in view.`
  })
  enableOnScrollThumbnailPrioritising: boolean = true;
  @ConfigProperty({
    type: NavBarConfig,
    tags: {
      name: $localize`Navigation bar`,
      uiIcon: 'ionMenuOutline',
      priority: ConfigPriority.advanced,
    }
  })
  NavBar: NavBarConfig = new NavBarConfig();
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Caption first naming`,
      priority: ConfigPriority.advanced,
    },
    description: $localize`Show the caption (IPTC 120) tags from the EXIF data instead of the filenames.`
  })
  captionFirstNaming: boolean = false; // shows the caption instead of the filename in the photo grid


  @ConfigProperty({
    type: ClientLightboxConfig,
    tags: {
      name: $localize`Lightbox`,
      uiIcon: 'ionImageOutline',
      priority: ConfigPriority.advanced,
    },
    description: $localize`Photo and video preview window.`
  })
  Lightbox: ClientLightboxConfig = new ClientLightboxConfig();

  @ConfigProperty({
    type: ThemesConfig,
    tags: {
      name: $localize`Themes`,
      uiIcon: 'ionBrushOutline',
      priority: ConfigPriority.advanced,
    },
    description: $localize`Pigallery2 uses Bootstrap 5.3 (https://getbootstrap.com/docs/5.3) for design (css, layout). In dark mode it sets 'data-bs-theme="dark"' to the <html> to take advantage bootstrap's color modes. For theming, read more at: https://getbootstrap.com/docs/5.3/customize/color-modes/`
  })
  Themes: ThemesConfig = new ThemesConfig();
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Inline blog starts open`,
      priority: ConfigPriority.advanced,
      githubIssue: 711
    },
    description: $localize`Makes inline blog (*.md files content) auto-open.`
  })
  InlineBlogStartsOpen: boolean = false;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Top blog starts open`,
      priority: ConfigPriority.advanced,
      githubIssue: 711
    },
    description: $localize`Makes top blog (*.md files content) auto-open.`
  })
  TopBlogStartsOpen: boolean = false;

  @ConfigProperty({
    type: AutoUpdateConfig,
    tags: {
      name: $localize`Auto update`,
      priority: ConfigPriority.advanced,
    },
    description: $localize`makes the gallery poll the backend for new photos in the given directory or search`
  })
  AutoUpdate: AutoUpdateConfig = new AutoUpdateConfig();
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientVideoConfig {
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Enable`,
      priority: ConfigPriority.advanced,
      uiResetNeeded: {db: true}
    }
  })
  enabled: boolean = true;
  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags: {
      name: $localize`Supported formats with transcoding`,
      priority: ConfigPriority.underTheHood,
      uiDisabled: (sb: ClientVideoConfig) => !sb.enabled,
      uiResetNeeded: {db: true}
    },
    description: $localize`Video formats that are supported after transcoding (with the built-in ffmpeg support).`
  })
  supportedFormatsWithTranscoding: string[] = ['avi', 'mkv', 'mov', 'wmv', 'flv', 'mts', 'm2ts', 'mpg', '3gp', 'm4v', 'mpeg', 'vob', 'divx', 'xvid', 'ts'];
  // Browser-supported video formats
  // Read more: https://www.w3schools.com/html/html5_video.asp
  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags: {
      name: $localize`Supported formats without transcoding`,
      priority: ConfigPriority.underTheHood,
      uiDisabled: (sb: ClientVideoConfig) => !sb.enabled,
      uiResetNeeded: {db: true}
    },
    description: $localize`Video formats that are supported also without transcoding. Browser supported formats: https://www.w3schools.com/html/html5_video.asp`
  })
  supportedFormats: string[] = ['mp4', 'webm', 'ogv', 'ogg'];

}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientPhotoConfig {


  @ConfigProperty({
    type: 'unsignedInt', max: 100,
    tags: {
      name: $localize`Map Icon size`,
      unit: 'px',
      priority: ConfigPriority.underTheHood
    },
    description: $localize`Icon size (used on maps).`,
  })
  iconSize: number = 45;

  @ConfigProperty({
    type: 'unsignedInt', tags: {
      name: $localize`Person thumbnail size`,
      unit: 'px',
      priority: ConfigPriority.underTheHood
    },
    description: $localize`Person (face) thumbnail size.`,
  })
  personThumbnailSize: number = 200;

  @ConfigProperty({
    type: 'array',
    arrayType: 'unsignedInt', tags: {
      name: $localize`Thumbnail and photo preview sizes`,
      priority: ConfigPriority.advanced,
      githubIssue: 806
    },
    description: $localize`Size of the thumbnails and photo previews. The best matching size will be used (smaller for photo and video thumbnail, bigger for photo preview). More sizes give better quality, but use more storage and CPU to render. If size is 240, that shorter side of the thumbnail will be 240 pixels.`,
  })
  thumbnailSizes: number[] = [320, 540, 1080, 2160];

  @ConfigProperty({
    type: 'unsignedInt',
    volatile: true,
    description: 'Updated to match the number of CPUs. This manny thumbnail will be concurrently generated.',
  })
  concurrentThumbnailGenerations: number = 1;


  @ConfigProperty({

    type: 'unsignedInt',
    tags: {
      name: $localize`Concurrent photo generation limit`,
      priority: ConfigPriority.underTheHood,
      uiResetNeeded: {server: true}
    },
    description: 'By default the app uses the number of cpus -1 concurrent threads to generate thumbnails. Set this number higher than 0 to limit the number of concurrent threads.',
  })
  concurrentThumbnailGenerationsLimit: number = 0;

  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags: {
      name: $localize`Supported photo formats`,
      priority: ConfigPriority.underTheHood,
      uiResetNeeded: {db: true}
    },
    description: $localize`Photo formats that are supported. Browser needs to support these formats natively. Also sharp (libvips) package should be able to convert these formats.`,
  })
  supportedFormats: string[] = ['gif', 'jpeg', 'jpg', 'jpe', 'png', 'webp', 'svg', 'avif', 'heic', 'dng', 'arw', 'tiff', 'jxl'];

  /**
   * Generates a map for bitwise operation from icon and normal thumbnails
   */
  generateThumbnailMap(): Record<number, number> {
    const m: Record<number, number> = {};
    [this.iconSize, ...[...this.thumbnailSizes].sort()].forEach((v, i) => {
      m[v] = Math.pow(2, i + 1);
    });
    return m;
  }

  /**
   * Generates a map for bitwise operation from icon and normal thumbnails
   */
  generateThumbnailMapEntries(): { size: number, bit: number }[] {
    return Object.entries(this.generateThumbnailMap()).map(v => ({size: parseInt(v[0]), bit: v[1]}));
  }
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientGPXCompressingConfig {
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Enable GPX compressing`,
      priority: ConfigPriority.advanced,
      githubIssue: 504,
      uiDisabled: (sc: unknown, c: ClientConfig) => !c.Map.enabled
    },
    description: $localize`Enables lossy (based on delta time and distance. Too frequent points are removed) GPX compression.`
  })
  enabled: boolean = true;
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientLivePhotoConfig {
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Enable`,
      priority: ConfigPriority.advanced,
      githubIssue: 609
    },
    description: $localize`Pairs Apple Live Photo still images with their companion video clips using Content Identifier metadata.`
  })
  enabled: boolean = true;
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientMediaConfig {
  @ConfigProperty({
    type: ClientVideoConfig,
    tags: {
      name: $localize`Video`,
      priority: ConfigPriority.advanced
    }
  })
  Video: ClientVideoConfig = new ClientVideoConfig();
  @ConfigProperty({
    type: ClientPhotoConfig,
    tags: {
      name: $localize`Photo`,
      priority: ConfigPriority.advanced
    }
  })
  Photo: ClientPhotoConfig = new ClientPhotoConfig();
  @ConfigProperty({
    type: ClientLivePhotoConfig,
    tags: {
      name: $localize`Live Photo`,
      priority: ConfigPriority.advanced
    }
  })
  LivePhoto: ClientLivePhotoConfig = new ClientLivePhotoConfig();
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientMetaFileConfig {
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`*.gpx files`,
      priority: ConfigPriority.advanced,
      uiResetNeeded: {db: true},
      uiDisabled: (sb: ClientMetaFileConfig, c: ClientConfig) => !c.Map.enabled
    },
    description: $localize`Reads *.gpx files and renders them on the map.`
  })
  gpx: boolean = true;

  @ConfigProperty({
    type: ClientGPXCompressingConfig,
    tags: {
      name: $localize`GPX compression`,
      priority: ConfigPriority.advanced,
      uiDisabled: (sb: ClientMetaFileConfig, c: ClientConfig) => !c.Map.enabled || !sb.gpx
    }
  })
  GPXCompressing: ClientGPXCompressingConfig = new ClientGPXCompressingConfig();

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Markdown files`,
      uiResetNeeded: {db: true},
      priority: ConfigPriority.advanced
    },
    description: $localize`Reads *.md files in a directory and shows the next to the map.`
  })
  markdown: boolean = true;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`*.pg2conf files`,
      uiResetNeeded: {db: true},
      priority: ConfigPriority.advanced
    },
    description: $localize`Reads *.pg2conf files (You can use it for custom sorting and saved search (albums)).`
  })
  pg2conf: boolean = true;
  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags: {
      name: $localize`Supported formats`,
      uiResetNeeded: {db: true},
      priority: ConfigPriority.underTheHood
    },
    description: $localize`The app will read and process these files.`
  })
  supportedFormats: string[] = ['gpx', 'pg2conf', 'md'];
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientFacesConfig {
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Enabled`,
      priority: ConfigPriority.advanced,
      uiResetNeeded: {db: true}
    }
  })
  enabled: boolean = true;


  @ConfigProperty({
    type: ClientFaceSortingConfig,
    tags: {
      name: $localize`Default sorting`,
      priority: ConfigPriority.advanced,
    },
    description: $localize`Default sorting on the faces page`
  })
  sorting: ClientFaceSortingConfig = new ClientFaceSortingConfig();

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Override keywords`,
      priority: ConfigPriority.underTheHood,
      uiResetNeeded: {db: true}
    },
    description: $localize`If a photo has the same face (person) name and keyword, the app removes the duplicate, keeping the face only.`
  })
  keywordsToPersons: boolean = true;
  @ConfigProperty({
    type: UserRoles, tags: {
      name: $localize`Face starring right`,
      priority: ConfigPriority.underTheHood,
      // the person routes read it when they are registered
      uiResetNeeded: {server: true}
    },
    description: $localize`Required minimum right to star (favourite) a face.`
  })
  writeAccessMinRole: UserRoles = UserRoles.Admin;
  @ConfigProperty({
    type: UserRoles, tags: {
      name: $localize`Face listing right`,
      priority: ConfigPriority.underTheHood,
      // the person routes read it when they are registered
      uiResetNeeded: {server: true}
    },
    description: $localize`Required minimum right to show the faces tab.`
  })
  readAccessMinRole: UserRoles = UserRoles.User;
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientServiceConfig {

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Page title`
    }
  })
  applicationTitle: string = 'PiGallery 2';

  @ConfigProperty({
    type: 'string',
    description: $localize`If you access the page from local network it's good to know the public url for creating sharing link.`,
    tags: {
      name: $localize`Page public url`,
      hint: typeof window !== 'undefined' ? window?.origin : '',
      uiOptional: true
    }
  })
  publicUrl: string = '';

  @ConfigProperty({
    type: 'string',
    description: $localize`If you access the gallery under a sub url (like: https://mydomain.com/myGallery), set it here. If it is not working you might miss the '/' from the beginning of the url.`,
    tags: {
      name: $localize`Url Base`,
      hint: '/myGallery',
      uiResetNeeded: {server: true},
      priority: ConfigPriority.advanced,
      uiOptional: true,
      githubIssue: 854
    }
  })
  urlBase: string = '';

  @ConfigProperty({
    type: 'string',
    description: 'PiGallery api path.',
    tags: {
      name: $localize`Api path`,
      uiResetNeeded: {server: true},
      priority: ConfigPriority.underTheHood
    }
  })
  apiPath: string = '/pgapi';

  @ConfigProperty({type: 'array', arrayType: 'string', volatile: true})
  languages: string[] | undefined;

  @ConfigProperty({
    type: 'string',
    description: $localize`Injects the content of this between the <head></head> HTML tags of the app. (You can use it to add analytics or custom code to the app).`,
    tags: {
      name: $localize`Custom HTML Head`,
      priority: ConfigPriority.advanced,
      uiResetNeeded: {server: true},
      githubIssue: 404,
      uiOptional: true
    }
  })
  customHTMLHead: string = '';


  @ConfigProperty({
    type: SVGIconConfig,
    tags: {
      name: $localize`Svg Icon`,
      uiType: 'SVGIconConfig',
      priority: ConfigPriority.advanced,
      githubIssue: 1028,
    },
    description: $localize`Sets the icon of the app. Rendered icons are cached in the tmp folder.`,
  })
    // source: https://icons.getbootstrap.com/
  svgIcon: SVGIconConfig = new SVGIconConfig(`0 0 512 512`, '<path d="m185.92 0.042372c-3.1045 0.19567-6.2676 1.0899-9.1546 3.163-16.085-8.0588-25.565 1.6894-23.504 14.76-5.3047 4.0078-10.768 7.8463-6.3153 20.688-4.8283 4.5113-5.2702 11.17-1.2227 20.894-4.5731 7.1343-3.0927 13.944 1.4676 20.445-5.0506 10.26 3.7514 20.507 6.2389 23.943-0.99909 6.6761-0.49742 13.458 11.016 21.392-1.2207 10.005 5.7492 14.415 12.419 19.045 12.567 8.1824 17.213 7.2406 27.088 10.328l-0.13366-1.1862c-15.833 3e-3 -31.017 6.2997-42.211 17.506l-24.715 24.736c-11.194 11.206-26.378 17.503-42.211 17.506h-34.984c-32.972 3.6e-4 -59.702 26.751-59.701 59.749v179.24c3.6312e-4 32.997 26.729 59.746 59.701 59.747h358.21c32.972-3.6e-4 59.7-26.75 59.701-59.747v-179.24c-0.0162-23.02-13.245-43.983-34.008-53.889 3.0728-1.7781 5.0617-4.3071 6.7327-7.0379 4.1124-1.032 17.438-3.2179 20.159-14.327 7.7661-2.0112 13.273-6.2767 14.255-14.719 9.3465-4.8456 13.285-10.23 12.484-16.792 11.694-7.0704 9.9759-13.526 8.4511-19.912 9.9742-8.687 8.874-22.288-8.6236-26.461-3.1292-12.25-18.501-15.32-20.733-16.133-1.3931-4.0275-3.7026-7.9496-14.353-10.399-4.4451-8.3291-12.211-9.9464-20.904-9.9225-6.4476-10.379-14.548-6.8393-22.216-7.2124-9.6958-7.4917-13.951-3.6525-20.032-3.5572-11.02-6.8739-16.687-2.7782-24.497 0.86675l-6.6602-2.5355c-21.868 3.9146-38.57 22.031-45.765 31.84 0.78895-12.143-0.36806-36.764-14.606-53.831l-6.7327-2.3414c-3.6422-7.8167-5.3526-14.6-18.209-16.423-4.7287-3.9225-5.388-9.6636-17.627-10.162-3.9701-2.9861-7.0841-7.4205-11.972-9.091-2.5588-0.82206-5.6927-0.97346-9.6817 0.32356-6.6078-5.7069-13.63-9.3648-22.385-5.8437-9.7319-4.9749-14.082-3.5883-17.674-1.2668-1.3952-0.50821-7.2885-3.6439-14.018-4.1239-1.0094-0.071996-2.0376-0.084841-3.0724-0.019609zm1.017 13.578c10.104 0.93027 18.591 7.2129 24.705 11.86 3.989-1.297 1.8817-5.4748-0.67601-9.9264 7.4731 3.9321 13.922 8.2611 19.542 13.058 4.4921-1.7738-6e-3 -6.9333-1.6283-10.934 11.32 6.6532 15.299 11.732 19.277 16.811 4.96-2.1534 2.5609-6.4373 1.1326-10.368 7.9224 6.6257 11.087 12.731 14.482 18.808 2.4625-1.6331 5.6853-2.3301 4.5577-8.9008 5.1605 6.0597 8.5191 12.233 10.344 18.398 4.8979-1.076 4.6167-5.1376 5.7471-8.2459 4.8158 7.9142 7.0028 15.201 10.195 22.743 1.3502-0.38818 3.143-2.596 5.5002-6.3575 10.495 21.313 19.172 68.475-19.542 71.864-19.845-33.079-47.35-62.019-80.099-88.028 39.018 41.712 59.701 71.578 68.828 93.932-5.6123 8.2892-13.186 12.888-21.423 15.182h-31.496c-9.0855-1.8937-17.047-4.8048-21.968-6.9301 3.5034-0.26396 6.761-1.0578 8.553-3.265-2.8932-4.1339-16.942-6.6095-24.423-15.054 3.8384 0.62815 5.771 0.45179 8.3395-1.4727-7.7461-5.9015-16.277-11.759-20.149-18.339 3.0088 1.096 5.5764 2.7998 10.448 1.4943-6.3427-7.0404-13.489-13.382-17.696-22.065 4.1118 1.3877 8.4445 3.0751 10.271 1.9806-5.5926-6.9871-9.844-14.035-12.948-21.216 5.3821 2.7304 8.0206 3.0315 9.7326 2.5551-3.457-7.4192-8.6517-14.592-9.4172-22.461 3.6436 2.9772 7.3478 4.8776 10.904 3.8631-0.36036-4.7513-7.3377-10.044-8.4022-21.322 4.3234 2.0148 8.7693 4.2946 10.093 3.6768 0.9645-8.9987-0.93024-14.97-2.5963-20.967 9.547 3.3675 23.877 8.6978 23.48 7.6733zm202.89 68.954c-1.1657 3.2054-4.0535 6.0044-0.89552 10.015 5.3574-3.5486 11.898-6.1175 19.744-7.4399-5.0841 4.3081-3.1624 6.8795-2.228 9.7499 6.5043-2.4708 12.815-5.0123 23.175-5.0887-3.6187 2.0919-8.2066 3.8292-5.7902 8.6694 6.3098-1.3316 12.62-2.6636 25.565-0.47848-3.8128 2.0212-10.67 3.0443-8.2709 7.3281 7.289-0.095 15.142 0.67658 23.357 2.5689-4.9157 1.7295-9.1161 3.6077-6.8934 7.1673 7.6683 0.37321 18.204 1.0216 26.541 6.8085l-7.9768 3.8043c-0.96209 0.52956 13.473 5.5674 22.914 9.2263-5.2605 3.5839-10.415 6.8757-15.456 14.39 0.61731 1.3249 5.4871 2.4391 10.093 3.6768-8.059 7.9545-16.768 7.4235-20.131 10.928 2.0376 3.1622 6.0354 3.9567 10.836 4.0553-5.7375 5.5002-14.227 7.6885-21.64 11.148 1.0057 1.4663 3.2192 2.9338 9.0958 4.3043-6.9901 3.5039-14.773 6.1675-23.545 7.9223 0.73194 1.9166 5.0978 3.5087 9.1389 5.0907-8.7991 3.945-18.346 4.207-27.726 5.5201 2.9287 4.0367 5.9538 4.4791 8.9626 5.575-7.1926 2.5501-17.455 1.4514-27.215 1.0864 0.46776 2.1663 1.3155 3.4454 2.7961 4.6612h-13.75c-5.1274-1.4192-9.4503-2.9189-11.788-2.2747-0.0214 0.78201 0.12538 1.5366 0.37044 2.2747h-6.1841c-2.2143-0.16717-4.4175-0.45785-6.5995-0.87068-17.23-8.2945-37.615-23.515-35.198-47.897 21.35-11.254 56.342-20.728 113.06-27.679-41.792-1.1427-81.452 3.3317-117.9 15.905-27.674-27.57 9.2662-58.115 30.995-67.691-0.70716 4.3624-0.65582 7.2407 0.12836 8.4067 7.2901-3.7246 13.646-7.8991 22.418-10.864zm-186.04 100.82h69.97c7.9167 2e-3 15.508 3.1505 21.105 8.7538l24.717 24.736c16.798 16.816 39.584 26.262 63.343 26.259h34.984c16.486 1.9e-4 29.85 13.375 29.85 29.873v179.24c-1.9e-4 16.499-13.365 29.873-29.85 29.873h-358.21c-16.486-1.8e-4 -29.85-13.375-29.85-29.873v-179.24c1.88e-4 -16.499 13.365-29.873 29.85-29.873h34.984c23.739-0.0128 46.501-9.4579 63.285-26.259l24.775-24.736c5.582-5.5884 13.149-8.736 21.045-8.7538zm35.016 59.749c-57.625 0.10848-104.28 46.889-104.28 104.56 0 57.669 46.656 104.45 104.28 104.56 57.625-0.10848 104.28-46.889 104.28-104.56 0-57.669-46.656-104.45-104.28-104.56zm-164.18 29.873c-8.2429 9e-5 -14.925 6.6874-14.925 14.937 0.03875 8.2218 6.7096 14.866 14.925 14.866s14.886-6.6446 14.925-14.866c-9.1e-5 -8.2493-6.6823-14.937-14.925-14.937zm164.18 0c41.206 0.0135 74.603 33.447 74.603 74.684 0 41.238-33.397 74.671-74.603 74.684-41.206-0.0135-74.603-33.447-74.603-74.684 0-41.238 33.397-74.671 74.603-74.684z"/>');


  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Reload client on server update`,
      priority: ConfigPriority.underTheHood,
      githubIssue: 1078
    },
    description: $localize`If set the UI will auto reload when client related config changed or the app was restarted (except when the UI shows the settings page).`,
  })
  reloadClientOnServerUpdate: boolean = true;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Hide sponsor links`,
      priority: ConfigPriority.underTheHood,
    },
    description: $localize`Hides the links that ask for supporting the development of PiGallery2 (on the about page and in the release notes).`,
  })
  hideSponsorLinks: boolean = false;

  /**
   * Normalized urlBase: '' or a path with a leading and no trailing '/' (e.g.: '/myGallery').
   */
  getUrlBase(): string {
    const base = (this.urlBase || '').trim().replace(/^\/+|\/+$/g, '');
    return base ? '/' + base : '';
  }

  /**
   * Host relative url of the app, respecting urlBase.
   * E.g.: getAppUrl() -> '/myGallery/', getAppUrl('/share/', key) -> '/myGallery/share/key'
   */
  getAppUrl(...parts: string[]): string {
    // concatUrls returns '.' for empty input
    const path = Utils.concatUrls(...parts).replace(/^(\.?\/)+/, '');
    return this.getUrlBase() + '/' + (path === '.' ? '' : path);
  }

  /**
   * Host relative url of the api, respecting urlBase. E.g.: '/myGallery/pgapi/gallery/content'
   */
  getApiUrl(...parts: string[]): string {
    return this.getAppUrl(this.apiPath, ...parts);
  }

  /**
   * Url of the app that can be shared with others: publicUrl + urlBase + parts.
   * If publicUrl is not set (e.g.: on the server side) it is host relative.
   */
  getPublicUrl(...parts: string[]): string {
    return (this.publicUrl || '').trim().replace(/\/+$/, '') + this.getAppUrl(...parts);
  }
}


@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientUserOIDCConfig {
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Enabled`,
      priority: ConfigPriority.advanced,
      uiResetNeeded: {server: true},
    }
  })
  enabled: boolean = false;

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Display name`,
      priority: ConfigPriority.advanced,
      uiOptional: true,
      relevant: (c: ClientUserOIDCConfig) => c.enabled,
      hint: 'Authentik'
    },
    description: $localize`Shown on the login button (client-visible).`
  })
  displayName: string = '';
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientUserConfig {

  @ConfigProperty<boolean, ClientConfig>({
    type: 'boolean',
    onNewValue: (value, config) => {
      if (config && value === false) {
        config.Sharing.enabled = false;
      }
    },
    tags: {
      uiResetNeeded: {server: true},
      name: $localize`Password protection`,
    },
    description: $localize`Enables user management with login to password protect the gallery.`,
  })
  authenticationRequired: boolean = true;

  @ConfigProperty({
    type: UserRoles, tags: {
      name: $localize`Default user right`,
      priority: ConfigPriority.advanced,
      uiResetNeeded: {server: true},
      relevant: (c: ClientUserConfig) => c.authenticationRequired === false
    },
    description: $localize`Default user right when password protection is disabled.`,
  })
  unAuthenticatedUserRole: UserRoles = UserRoles.Admin;

  @ConfigProperty({
    type: ClientUserOIDCConfig,
    tags: {
      name: $localize`OpenID Connect`,
      priority: ConfigPriority.advanced,
      uiResetNeeded: {server: true},
      uiIcon: 'ionFingerPrint',
      githubIssue: 1096
    },
    description: $localize`Setup SSO with external authentication apps like Authentik or Authelia`,
  })
  oidc: ClientUserOIDCConfig = new ClientUserOIDCConfig();
}


@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientExtensionsConfig {
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Enabled`,
      priority: ConfigPriority.advanced,
    }
  })
  enabled: boolean = true;
}

@SubConfigClass({tags: {client: true}, softReadonly: true})
export class ClientUploadConfig {
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Enabled`,
    }
  })
  enabled: boolean = false;

  @ConfigProperty({
    type: UserRoles,
    tags: {
      name: $localize`Minimum user role`,
      // the upload route reads it when it is registered
      uiResetNeeded: {server: true}
    },
    description: $localize`Minimum user role to enable file upload.`
  })
  minimumRole: UserRoles = UserRoles.Admin;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Require uploader.pg2conf`,
    },
    description: $localize`Only enable upload in folder where an ".uploader.pg2conf" is present in the folder.`
  })
  enforcedDirectoryConfig: boolean = false;

  @ConfigProperty({
    type: 'unsignedInt', min: 1,
    tags: {
      name: $localize`Maximum file size`,
      priority: ConfigPriority.advanced,
      githubIssue: 1314,
      unit: 'MB'
    },
    description: $localize`Larger files are not uploaded. A reverse proxy in front of the gallery has its own limit (e.g. client_max_body_size of nginx): set it at least this high.`
  })
  maxFileSizeMB: number = 500;

  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags: {
      name: $localize`Blocked extensions`,
      priority: ConfigPriority.underTheHood,
    },
    description: $localize`Files with these extensions cannot be uploaded, even if they are supported. *.pg2conf files control sorting, saved searches and upload permission of a folder, *.svg files can contain scripts.`
  })
  blockedExtensions: string[] = ['pg2conf', 'svg'];
}

@SubConfigClass<TAGS>({tags: {client: true}, softReadonly: true})
export class ClientConfig {

  @ConfigProperty({type: ClientServiceConfig})
  Server: ClientServiceConfig = new ClientServiceConfig();

  @ConfigProperty({type: ClientUserConfig})
  Users: ClientUserConfig = new ClientUserConfig();

  @ConfigProperty({
    type: ClientGalleryConfig,
    tags: {
      name: $localize`Gallery`,
      uiIcon: 'ionBrowsersOutline'
    },
  })
  Gallery: ClientGalleryConfig = new ClientGalleryConfig();

  @ConfigProperty({type: ClientMediaConfig})
  Media: ClientMediaConfig = new ClientMediaConfig();

  @ConfigProperty({type: ClientMetaFileConfig})
  MetaFile: ClientMetaFileConfig = new ClientMetaFileConfig();

  @ConfigProperty({
    type: ClientAlbumConfig,
    tags: {
      name: $localize`Album`,
      uiIcon: 'ionAlbumsOutline',
      uiJob: [{
        job: DefaultsJobs[DefaultsJobs['Album Reset']],
        hideProgress: true
      }]
    },
  })
  Album: ClientAlbumConfig = new ClientAlbumConfig();

  @ConfigProperty({
    type: ClientSearchConfig,
    tags: {
      name: $localize`Search`,
      uiIcon: 'ionSearchOutline'
    },
  })
  Search: ClientSearchConfig = new ClientSearchConfig();

  @ConfigProperty({type: ClientSharingConfig})
  Sharing: ClientSharingConfig = new ClientSharingConfig();

  @ConfigProperty({
    type: ClientMapConfig,
    tags: {
      name: $localize`Map`,
      uiIcon: 'ionLocationOutline'
    },
  })
  Map: ClientMapConfig = new ClientMapConfig();

  @ConfigProperty({
    type: ClientFacesConfig,
    tags: {
      name: $localize`Faces`,
      uiIcon: 'ionPeopleOutline'
    },
  })
  Faces: ClientFacesConfig = new ClientFacesConfig();

  @ConfigProperty({
    type: ClientRandomPhotoConfig,
    tags: {
      name: $localize`Random photo`,
      uiIcon: 'ionShuffleOutline',
      githubIssue: 392
    },
    description: $localize`This feature enables you to generate 'random photo' urls. That URL returns a photo random selected from your gallery. You can use the url with 3rd party application like random changing desktop background. Note: With the current implementation, random link also requires login.`
  })
  RandomPhoto: ClientRandomPhotoConfig = new ClientRandomPhotoConfig();


  @ConfigProperty({
    type: ClientExtensionsConfig,
    tags: {
      name: $localize`Extensions`,
      uiIcon: 'ionExtensionPuzzleOutline'
    },
  })
  Extensions: ClientExtensionsConfig = new ClientExtensionsConfig();

  @ConfigProperty({
    type: ClientUploadConfig,
    tags: {
      name: $localize`Upload`,
      uiIcon: 'ionCloudUploadOutline'
    },
  })
  Upload: ClientUploadConfig = new ClientUploadConfig();
}
