/* eslint-disable @typescript-eslint/no-inferrable-types */
import {ConfigPriority, DatabaseType, FFmpegPresets, LogLevel, ReIndexingSensitivity, SQLLogLevel} from '../Enums';
import {
  AfterJobTrigger,
  JobScheduleDTO,
  JobTrigger,
  JobTriggerType,
  NeverJobTrigger,
  PeriodicJobTrigger,
  ScheduledJobTrigger,
} from '../../entities/job/JobScheduleDTO';
import {ClientConfig, ClientGPXCompressingConfig, ClientMediaConfig, ClientMetaFileConfig, ClientPhotoConfig, ClientServiceConfig, ClientSharingConfig, ClientSortingConfig, ClientUploadConfig, ClientUserConfig, ClientUserOIDCConfig, ClientVideoConfig, TAGS} from '../public/ClientConfig';
import {ConfigProperty, SubConfigClass} from 'typeconfig/common';
import {DefaultsJobs} from '../../entities/job/JobDTO';
import {DirectorySearch, SearchQueryDTO, SearchQueryTypes, TextSearch, TextSearchQueryMatchTypes,} from '../../entities/SearchQueryDTO';
import {SortByTypes} from '../../entities/SortingMethods';
import {UserRoles} from '../../entities/UserDTO';
import {MediaPickDTO} from '../../entities/MediaPickDTO';
import {ServerExtensionsConfig} from './subconfigs/ServerExtensionsConfig';
import {MessagingConfig} from './subconfigs/MessagingConfig';

declare let $localize: (s: TemplateStringsArray) => string;

if (typeof $localize === 'undefined') {
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  global.$localize = (s: TemplateStringsArray) => s;
}


export type videoCodecType = 'libvpx-vp9' | 'libx264' | 'libvpx' | 'libx265';
export type videoResolutionType =
  | 240
  | 360
  | 480
  | 720
  | 1080
  | 1440
  | 2160
  | 4320;
export type videoFormatType = 'mp4' | 'webm';

@SubConfigClass({softReadonly: true})
export class MySQLConfig {
  @ConfigProperty({
    type: 'string',
    envAlias: 'MYSQL_HOST',
    tags:
      {
        name: $localize`Host`,
        uiResetNeeded: {server: true},
        priority: ConfigPriority.advanced
      },
  })
  host: string = 'localhost';
  @ConfigProperty({
    type: 'float',
    envAlias: 'MYSQL_PORT', min: 0, max: 65535,
    tags:
      {
        name: $localize`Port`,
        uiResetNeeded: {server: true},
        priority: ConfigPriority.advanced
      },
  })
  port: number = 3306;
  @ConfigProperty({
    type: 'string',
    envAlias: 'MYSQL_DATABASE',
    tags:
      {
        name: $localize`Database`,
        uiResetNeeded: {server: true},
        priority: ConfigPriority.advanced
      },
  })
  database: string = 'pigallery2';
  @ConfigProperty({
    type: 'string',
    envAlias: 'MYSQL_USERNAME',
    tags:
      {
        name: $localize`Username`,
        uiResetNeeded: {server: true},
        priority: ConfigPriority.advanced
      },
  })
  username: string = '';
  @ConfigProperty({
    envAlias: 'MYSQL_PASSWORD', type: 'password',
    tags:
      {
        name: $localize`Password`,
        uiResetNeeded: {server: true},
        priority: ConfigPriority.advanced
      }
  })
  password: string = '';
}

@SubConfigClass({softReadonly: true})
export class SQLiteConfig {
  @ConfigProperty({
    type: 'string',
    tags:
      {
        name: $localize`Sqlite db filename`,
        uiResetNeeded: {server: true},
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Sqlite will save the db with this filename.`,
  })
  DBFileName: string = 'sqlite.db';

  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`Accent-insensitive search`,
        priority: ConfigPriority.advanced,
        githubIssue: 729,
        uiWarning: (v: unknown) => v === true ?
          $localize`Slows down the database significantly: every text search and autocomplete becomes several times slower, which is noticeable on a large gallery or a Raspberry Pi.` :
          undefined
      },
    description: $localize`Search and autocomplete ignore the accents and the case of every letter (e.g. "padme" finds "Padmé"), like on MySQL. Without it SQLite ignores only the case of the English letters. Warning: it slows down the database significantly, text searches become several times slower.`,
  })
  accentInsensitiveSearch: boolean = false;
}

@SubConfigClass({softReadonly: true})
export class UserConfig {
  @ConfigProperty({
    type: 'string',
    tags:
      {
        name: $localize`Name`,
        priority: ConfigPriority.underTheHood
      }
  })
  name!: string; // set by the constructor or loaded from the config

  @ConfigProperty({
    type: UserRoles,
    tags:
      {
        name: $localize`Role`,
        priority: ConfigPriority.underTheHood
      },
  })
  role: UserRoles = UserRoles.User;

  @ConfigProperty<string, ServerConfig, TAGS>({
    type: 'string',
    tags:
      {
        name: $localize`Password`,
        priority: ConfigPriority.underTheHood,
        relevant: (c: UserConfig) => !c.encrypted
      },
    description: $localize`Unencrypted, temporary password. App will encrypt it and delete this.`
  })
  password!: string;

  @ConfigProperty({
    type: 'string',
    tags:
      {
        name: $localize`Encrypted password`,
        priority: ConfigPriority.underTheHood,
        secret: true
      },
  })
  encryptedPassword: string | undefined;

  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        priority: ConfigPriority.underTheHood,
        relevant: () => false // never render this on UI. Only used to indicate that encryption is done.
      },
  })
  encrypted!: boolean;

  constructor(name?: string, password?: string, role?: UserRoles) {
    if (name) {
      this.name = name;
    }
    if (typeof role !== 'undefined') {
      this.role = role;
    }
    if (password) {
      this.password = password;
    }
  }
}

@SubConfigClass({softReadonly: true})
export class ServerDataBaseConfig {
  @ConfigProperty<DatabaseType, ServerConfig>({
    type: DatabaseType,
    tags:
      {
        name: $localize`Type`,
        priority: ConfigPriority.advanced,
        uiResetNeeded: {db: true},
        githubIssue: 573
      },
    description: $localize`SQLite is recommended. MySQL needs version 8.0 or newer, MariaDB 10.6 or newer.`
  })
  type: DatabaseType = DatabaseType.sqlite;

  @ConfigProperty({
    type: 'string',
    tags:
      {
        name: $localize`Database folder`,
        uiResetNeeded: {server: true},
        priority: ConfigPriority.advanced
      },
    description: $localize`All file-based data will be stored here (sqlite database, job history data).`,
  })
  dbFolder: string = 'db';

  @ConfigProperty({
    type: SQLiteConfig,
    tags:
      {
        name: $localize`SQLite`,
        uiResetNeeded: {db: true},
        relevant: (c: ServerDataBaseConfig) => c.type === DatabaseType.sqlite,
      }
  })
  sqlite?: SQLiteConfig = new SQLiteConfig();

  @ConfigProperty({
    type: MySQLConfig,
    tags:
      {
        name: $localize`MySQL`,
        uiResetNeeded: {db: true},
        relevant: (c: ServerDataBaseConfig) => c.type === DatabaseType.mysql,
      }
  })
  mysql?: MySQLConfig = new MySQLConfig();


}


@SubConfigClass({softReadonly: true})
export class ServerUserOIDCConfig extends ClientUserOIDCConfig {

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Issuer URL`,
      priority: ConfigPriority.advanced,
      uiResetNeeded: {server: true},
      uiOptional:true,
      relevant: (c: ServerUserOIDCConfig) => c.enabled,
      hint: 'https://auth.example.com/application/o/pigallery2/',
      uiWarning: (v: unknown) => typeof v === 'string' && v.trim().toLowerCase().startsWith('http://') ?
        $localize`With an http:// Issuer URL, the provider can't be verified and the login can be read on the network. Use it only for local tests.` :
        undefined
    },
    description: $localize`OIDC provider Issuer URL`
  })
  issuerUrl: string = '';

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Client ID`,
      priority: ConfigPriority.advanced,
      uiOptional:true,
      relevant: (c: ServerUserOIDCConfig) => c.enabled,
      uiResetNeeded: {server: true}
    }
  })
  clientId: string = '';

  @ConfigProperty({
    type: 'password',
    tags: {
      name: $localize`Client secret`,
      priority: ConfigPriority.advanced,
      uiOptional:true,
      relevant: (c: ServerUserOIDCConfig) => c.enabled,
      uiResetNeeded: {server: true}
    }
  })
  clientSecret: string = '';

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Post secret`,
      priority: ConfigPriority.advanced,
      uiOptional:true,
      relevant: (c: ServerUserOIDCConfig) => c.enabled,
      uiResetNeeded: {server: true}
    },
    description: $localize`Send secret using HTTP POST instead of HTTP Basic Auth. Some providers require this (Google).`
  })
  useClientSecretPost: boolean = false;

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Redirect URI`, priority:
      ConfigPriority.advanced,
      hint: 'https://example.com/pgapi/auth/oidc/callback',
      uiOptional:true,
      relevant: (c: ServerUserOIDCConfig) => c.enabled,
      uiResetNeeded: {server: true}
    },
    description: $localize`Full callback URL registered at the provider (e.g.: https://example.com/pgapi/auth/oidc/callback)`
  })
  redirectUri: string = '';

  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags: {
      name: $localize`Scopes`,
      relevant: (c: ServerUserOIDCConfig) => c.enabled,
      priority: ConfigPriority.advanced
    }
  })
  scopes: string[] = ['openid', 'profile', 'email'];

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Username claim`,
      relevant: (c: ServerUserOIDCConfig) => c.enabled,
      priority: ConfigPriority.advanced
    },
    description: $localize`JWT claim to use for matching user name. Defaults to preferred_username; fallbacks to email if empty.`
  })
  usernameClaim: string = 'preferred_username';

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Email claim`,
      relevant: (c: ServerUserOIDCConfig) => c.enabled,
      priority: ConfigPriority.advanced
    }
  })
  emailClaim: string = 'email';

  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags: {
      name: $localize`Allowed email domains`,
      uiOptional:true,
      relevant: (c: ServerUserOIDCConfig) => c.enabled,
      priority: ConfigPriority.advanced,
    },
    description: $localize`If set, only identities with emails in these domains will be accepted. If the provider sends no user name, users are matched by the part of their email before the @ (without allowed domains: by their full, verified email).`
  })
  allowedDomains: string[] = [];

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Auto-create users`,
      relevant: (c: ServerUserOIDCConfig) => c.enabled,
      priority: ConfigPriority.advanced
    },
    description: $localize`If enabled, unknown users will be created on first login. If disabled, only existing app users can log in.`
  })
  autoCreateUser: boolean = false;

  @ConfigProperty({
    type: UserRoles,
    tags: {
      name: $localize`Auto-created user role`,
      relevant: (c: ServerUserOIDCConfig) => c.enabled && c.autoCreateUser,
      priority: ConfigPriority.advanced,
      // LimitedGuest is reserved for sharing users
      uiOptions: [UserRoles.Guest, UserRoles.User, UserRoles.Admin, UserRoles.Developer]
    },
    constraint: {
      assert: (v: UserRoles) => v >= UserRoles.Guest,
      assertReason: 'Users.oidc.autoCreateUserRole should be at least Guest.',
      fallBackValue: UserRoles.Guest
    },
    description: $localize`Role of the users that are created on their first OIDC login.`
  })
  autoCreateUserRole: UserRoles = UserRoles.Guest;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Strict security`,
      relevant: (c: ServerUserOIDCConfig) => c.enabled,
      priority: ConfigPriority.advanced
    },
    description: $localize`Enable if not everyone at your OIDC provider is trusted. Existing users get linked to their provider account on first login only by a verified email that is also their user name, and later only that account can log in as them. Only users up to "Max role for linking" can be linked. Unlink users in the user list, e.g. after reinstalling the provider.`
  })
  strictSecurity: boolean = false;

  @ConfigProperty({
    type: UserRoles,
    tags: {
      name: $localize`Max role for linking`,
      relevant: (c: ServerUserOIDCConfig) => c.enabled && c.strictSecurity,
      priority: ConfigPriority.advanced,
      uiOptions: [UserRoles.Guest, UserRoles.User, UserRoles.Admin, UserRoles.Developer]
    },
    description: $localize`Highest role an existing, not yet linked app user can have to get linked on the first OIDC login. To link an admin: set this to Admin, log in with OIDC once, then set it back.`
  })
  strictLinkMaxRole: UserRoles = UserRoles.User;
}


@SubConfigClass({softReadonly: true})
export class DirectorySearchConfig implements DirectorySearch {
  // It is always a directory search. Kept in the config so the entries are proper search queries.
  @ConfigProperty({
    type: SearchQueryTypes,
    tags: {
      name: $localize`Type`,
      priority: ConfigPriority.underTheHood,
      relevant: () => false
    },
  })
  type: SearchQueryTypes.directory = SearchQueryTypes.directory;

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Directory`,
      priority: ConfigPriority.advanced,
      uiAllowSpaces: true
    },
    description: $localize`Directory path relative to the images folder. E.g.: /photos/private. With glob match, * and ? wildcards can be used: /photos/private/* matches the directory and everything below it, /photos/private/?* matches only below it.`,
  })
  value: string = '';

  @ConfigProperty({
    type: TextSearchQueryMatchTypes,
    tags: {
      name: $localize`Match type`,
      priority: ConfigPriority.advanced
    },
    description: $localize`exact_match: only the given directory. like: any directory whose path contains the text. globMatch: the whole path matches the pattern, * matches anything (including /), ? matches one character.`,
  })
  matchType: TextSearchQueryMatchTypes = TextSearchQueryMatchTypes.exact_match;

  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Negate`,
      priority: ConfigPriority.advanced
    },
    description: $localize`Matches directories that do NOT match the search.`,
  })
  negate: boolean = false;

  constructor(value = '', matchType = TextSearchQueryMatchTypes.exact_match, negate = false) {
    this.value = value;
    this.matchType = matchType;
    this.negate = negate;
  }
}

@SubConfigClass({softReadonly: true})
export class ServerUserConfig extends ClientUserConfig {
  @ConfigProperty({
    type: 'array',
    arrayType: UserConfig,
    tags:
      {
        name: $localize`Enforced users`,
        priority: ConfigPriority.underTheHood,
        uiResetNeeded: {server: true},
        uiOptional: true,
        githubIssue: 575
      },
    description: $localize`Creates these users in the DB during startup if they do not exist. If a user with this name exist, it won't be overwritten, even if the role is different.`,
  })
  enforcedUsers: UserConfig[] = [];


  @ConfigProperty({
    type: 'object',
    tags: {
      name: $localize`Media allow list`,
      priority: ConfigPriority.advanced,
      uiType: 'SearchQuery',
      githubIssue: 1015
    },
    description: $localize`Setting a non empty search query here will make the app to only SHOW photos and videos that match the query. You can override this at every user separately.`,
  })
  allowQuery: SearchQueryDTO = {
    type: SearchQueryTypes.any_text,
    value: '',
  } as TextSearch;

  @ConfigProperty({
    type: 'object',
    tags: {
      name: $localize`Media block list`,
      priority: ConfigPriority.advanced,
      uiType: 'SearchQuery',
      githubIssue: 1015
    },
    description: $localize`Setting a non empty search query here will make the app to HIDE photos and videos that match the query. You can override this at every user separately.`,
  })
  blockQuery: SearchQueryDTO = {
    type: SearchQueryTypes.any_text,
    value: '',
  } as TextSearch;

  @ConfigProperty({
    type: 'array',
    arrayType: DirectorySearchConfig,
    tags: {
      name: $localize`Directory allow list`,
      priority: ConfigPriority.advanced,
      githubIssue: 1133
    },
    description: $localize`If not empty, the app only SHOWS directories (and the photos and videos in them) that match any of these directory searches. Parent directories of an allowed directory are still navigable, but their content is hidden. You can override this at every user separately.`,
  })
  allowDirectoryList: DirectorySearchConfig[] = [];

  @ConfigProperty({
    type: 'array',
    arrayType: DirectorySearchConfig,
    tags: {
      name: $localize`Directory block list`,
      priority: ConfigPriority.advanced,
      githubIssue: 1133
    },
    description: $localize`The app HIDES directories (and the photos and videos in them) that match any of these directory searches. Use a glob match (e.g.: /photos/private/*) to block a directory with all of its subdirectories. You can override this at every user separately.`,
  })
  blockDirectoryList: DirectorySearchConfig[] = [];

  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`Suppress default user warning`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`if true, the app won't show a warning for using the default user.`
  })
  suppressDefUserWarn: boolean = false;

  @ConfigProperty({
    type: ServerUserOIDCConfig,
    tags: {
      name: $localize`OpenID Connect`,
      priority: ConfigPriority.advanced,
      uiResetNeeded: {server: true},
      uiIcon: 'ionFingerPrint',
      githubIssue: 1096
    },
    description:  $localize`Setup SSO with external authentication apps like Authentik or Authelia`,
  })
  override oidc: ServerUserOIDCConfig = new ServerUserOIDCConfig();
}


@SubConfigClass({softReadonly: true})
export class ServerPhotoConfig extends ClientPhotoConfig {
  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`High quality resampling`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`if true, 'lanczos3' will used to scale photos, otherwise faster but lower quality 'nearest'.`
  })
  useLanczos3: boolean = true;
  @ConfigProperty({
    max: 100, min: 1, type: 'unsignedInt',
    tags:
      {
        name: $localize`Converted photo and thumbnail quality`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Between 0-100.`
  })
  quality = 80;

  @ConfigProperty({
    type: 'object',
    tags:
      {
        name: $localize`Sharp options`,
        priority: ConfigPriority.underTheHood,
        githubIssue: 980
      },
    description: $localize`Add any sharp options here. They will be added to sharp constructor as raw params. See: https://sharp.pixelplumbing.com/api-constructor/.`
  })
  sharpOptions = {test: 444};

  @ConfigProperty({
    type: 'float',
    tags:
      {
        name: $localize`Person face margin`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`This ratio of the face bounding box will be added to the face as a margin. Higher number add more margin.`
  })
  personFaceMargin: number = 0.7; // in ratio [0-1]
  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`Keep Gif animation`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Converts Gif to animated webp.`
  })
  animateGif = true;
}

@SubConfigClass({softReadonly: true})
export class ServerGPXCompressingConfig extends ClientGPXCompressingConfig {
  @ConfigProperty({
    type: 'boolean',
    tags:
      {
        name: $localize`OnTheFly *.gpx compression`,
        priority: ConfigPriority.advanced,
        uiDisabled: (sc: ServerGPXCompressingConfig, c: ServerConfig) => !c.Map.enabled || !sc.enabled || !c.MetaFile.gpx
      },
    description: $localize`Enables on the fly *.gpx compression.`,
  })
  onTheFly: boolean = true;
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Min distance`,
        priority: ConfigPriority.underTheHood,
        unit: 'm',
        uiDisabled: (sc: ServerGPXCompressingConfig, c: ServerConfig) => !c.Map.enabled || !sc.enabled || !c.MetaFile.gpx
      },
    description: $localize`Filters out entry that are closer than this to each other in meters.`
  })
  minDistance: number = 5;
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Max middle point deviance`,
        priority: ConfigPriority.underTheHood,
        unit: 'm',
        uiDisabled: (sc: ServerGPXCompressingConfig, c: ServerConfig) => !c.Map.enabled || !sc.enabled || !c.MetaFile.gpx
      },
    description: $localize`Filters out entry that would fall on the line if we would just connect the previous and the next points. This setting sets the sensitivity for that (higher number, more points are filtered).`
  })
  maxMiddleDeviance: number = 5;
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Min time delta`,
        priority: ConfigPriority.underTheHood,
        unit: 'ms',
        uiDisabled: (sc: ServerGPXCompressingConfig, c: ServerConfig) => !c.Map.enabled || !sc.enabled || !c.MetaFile.gpx
      },
    description: $localize`Filters out entry that are closer than this in time in milliseconds.`
  })
  minTimeDistance: number = 5000;
}

@SubConfigClass({softReadonly: true})
export class ServerMetaFileConfig extends ClientMetaFileConfig {
  @ConfigProperty({
    type: ServerGPXCompressingConfig,
    tags:
      {
        name: $localize`GPX compression`,
        priority: ConfigPriority.advanced,
        uiJob: [{
          job: DefaultsJobs[DefaultsJobs['GPX Compression']],
          relevant: (c: ClientConfig) => c.MetaFile.GPXCompressing.enabled
        }, {
          job: DefaultsJobs[DefaultsJobs['Delete Compressed GPX']],
          relevant: (c: ClientConfig) => c.MetaFile.GPXCompressing.enabled
        }]
      }
  })
  override GPXCompressing: ServerGPXCompressingConfig = new ServerGPXCompressingConfig();
}


@SubConfigClass({softReadonly: true})
export class ServerSharingConfig extends ClientSharingConfig {
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Update timeout`,
        priority: ConfigPriority.underTheHood,
        unit: 'ms'
      },
    description: $localize`After creating a sharing link, it can be updated for this long.`
  })
  updateTimeout: number = 1000 * 60 * 5;
}

@SubConfigClass({softReadonly: true})
export class ServerIndexingConfig {
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Index cache timeout`,
        priority: ConfigPriority.underTheHood,
        unit: 'ms'
      },
    description: $localize`If there was no indexing in this time, it reindexes. (skipped if indexes are in DB and sensitivity is low).`
  })
  cachedFolderTimeout: number = 1000 * 60 * 60; // Do not rescans the folder if seems ok
  @ConfigProperty({
    type: ReIndexingSensitivity,
    tags:
      {
        name: $localize`Folder reindexing sensitivity`,
        priority: ConfigPriority.advanced
      },
    description: $localize`Set the reindexing sensitivity. High value check the folders for change more often.  Setting to never only indexes if never indexed or explicit running the Indexing Job.`
  })
  reIndexingSensitivity: ReIndexingSensitivity = ReIndexingSensitivity.low;
  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags:
      {
        name: $localize`Exclude folders`,
        priority: ConfigPriority.advanced,
        uiResetNeeded: {server: true, db: true},
        uiOptional: true,
        uiAllowSpaces: true
      },
    description: $localize`Folders to skip. A name (e.g.: temp*) matches folders anywhere, supports * and ? and is case-sensitive. 'a/b' is relative to the images folder, '/a/b' is an absolute path.`,
  })
  excludeFolderList: string[] = ['.Trash-1000', '.dtrash', '$RECYCLE.BIN'];
  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags:
      {
        name: $localize`Exclude folders containing`,
        priority: ConfigPriority.advanced,
        uiResetNeeded: {server: true, db: true},
        uiOptional: true,
        hint: $localize`.ignore;.pg2ignore`
      },
    description: $localize`Skip folders that contain a file with any of these names.`,
  })
  excludeFileList: string[] = [];
  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags:
      {
        name: $localize`Exclude files`,
        priority: ConfigPriority.advanced,
        uiResetNeeded: {server: true, db: true},
        uiOptional: true,
        hint: $localize`.*;*.rm`
      },
    description: $localize`Photos and videos to skip by file name. Supports * and ?, case-sensitive. E.g.: ._* or *.rm`,
  })
  excludeFilenameList: string[] = [];
}

@SubConfigClass({softReadonly: true})
export class ServerDuplicatesConfig {
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Max duplicates`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Maximum number of duplicates to list.`
  })
  listingLimit: number = 1000;
}

@SubConfigClass({softReadonly: true})
export class ServerLogConfig {
  @ConfigProperty({
    type: LogLevel,
    tags: {
      name: $localize`Level`,
      priority: ConfigPriority.advanced,
    },
    description: $localize`Logging level.`
  })
  level: LogLevel = LogLevel.info;
  @ConfigProperty({
    type: SQLLogLevel,
    tags: {
      name: $localize`Sql Level`,
      priority: ConfigPriority.underTheHood,
    },
    description: $localize`Logging level for SQL queries.`
  })
  sqlLevel: SQLLogLevel = SQLLogLevel.error;
  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Log file`,
      priority: ConfigPriority.advanced,
      uiOptional: true,
      githubIssue: 519,
    },
    constraint: {
      assert: (v: string) => !v || v.trim() !== '',
      assertReason: 'Server.Log.file can\'t be only spaces. Leave it empty to only log to the console.',
      fallBackValue: ''
    },
    description: $localize`If set, the app also writes its log to this file (absolute or relative to the app's folder), e.g. for Fail2Ban. Lines have an ISO timestamp and no colours. Above 10 MB the file is renamed to .1 and a new one is started. Leave it empty to only log to the console.`
  })
  file: string = '';
  @ConfigProperty({
    type: 'boolean',
    tags: {
      name: $localize`Server timing`,
      priority: ConfigPriority.underTheHood,
    },
    description: $localize`If enabled, the app adds "Server-Timing" http header to the response.`
  })
  logServerTiming: boolean = false;
}

/**
 * This is a "Hack" for the typeconfig
 * The config should contain all the fields that are settable,
 * otherwise change detection won't work, and we can't save the config.
 * WARN: Do not use this class directly, use the separate Trigger classes below
 */
@SubConfigClass({softReadonly: true})
export class JobTriggerConfigBase {

  @ConfigProperty({type: JobTriggerType})
  readonly type: JobTriggerType = JobTriggerType.never;
  @ConfigProperty({type: 'unsignedInt'})
  time?: number | undefined; // data time
  @ConfigProperty({type: 'unsignedInt', max: 7})
  periodicity?: number | undefined = 7; // 0-6: week days 7 every day
  @ConfigProperty({type: 'unsignedInt', max: 23 * 60 + 59})
  atTime?: number | undefined = 0; // daytime
  @ConfigProperty({type: 'string'})
  afterScheduleName?: string | undefined; // runs after schedule
}

@SubConfigClass({softReadonly: true})
export class NeverJobTriggerConfig extends JobTriggerConfigBase implements NeverJobTrigger {
  @ConfigProperty({type: JobTriggerType})
  override readonly type = JobTriggerType.never;
}

@SubConfigClass({softReadonly: true})
export class ScheduledJobTriggerConfig extends JobTriggerConfigBase implements ScheduledJobTrigger {
  @ConfigProperty({type: JobTriggerType})
  override readonly type = JobTriggerType.scheduled;

  @ConfigProperty({type: 'unsignedInt'})
  override time!: number; // data time
}

@SubConfigClass({softReadonly: true})
export class PeriodicJobTriggerConfig extends JobTriggerConfigBase implements PeriodicJobTrigger {
  @ConfigProperty({type: JobTriggerType})
  override readonly type = JobTriggerType.periodic;
  @ConfigProperty({type: 'unsignedInt', max: 7})
  override periodicity: number | undefined = 7; // 0-6: week days 7 every day
  @ConfigProperty({type: 'unsignedInt', max: 23 * 60 + 59})
  override atTime: number | undefined = 0; // daytime
}

@SubConfigClass({softReadonly: true})
export class AfterJobTriggerConfig extends JobTriggerConfigBase implements AfterJobTrigger {
  @ConfigProperty({type: JobTriggerType})
  override readonly type = JobTriggerType.after;
  @ConfigProperty({type: 'string'})
  override afterScheduleName: string | undefined; // runs after schedule

  constructor(afterScheduleName?: string) {
    super();
    this.afterScheduleName = afterScheduleName;
  }
}

@SubConfigClass({softReadonly: true})
export class JobScheduleConfig implements JobScheduleDTO {
  @ConfigProperty({type: 'string'})
  name: string;
  @ConfigProperty({type: 'string'})
  jobName: string;
  @ConfigProperty({type: 'object'})
  config: Record<string, string | number | boolean | string[] | number[] | MediaPickDTO[]> = {};
  @ConfigProperty({type: 'boolean'})
  allowParallelRun: boolean = false;
  @ConfigProperty({
    type: JobTriggerConfigBase,
    typeBuilder: (v: JobTrigger) => {
      const type = typeof v.type === 'number' ? v.type : JobTriggerType[v.type];
      switch (type) {
        case JobTriggerType.after:
          return AfterJobTriggerConfig;
        case JobTriggerType.never:
          return NeverJobTriggerConfig;
        case JobTriggerType.scheduled:
          return ScheduledJobTriggerConfig;
        case JobTriggerType.periodic:
          return PeriodicJobTriggerConfig;
      }
      // an unknown trigger type; typeconfig's typing has no "no type" value for typeBuilder
      return null as unknown as typeof NeverJobTriggerConfig;
    },
  })
  trigger:
    | AfterJobTriggerConfig
    | NeverJobTriggerConfig
    | PeriodicJobTriggerConfig
    | ScheduledJobTriggerConfig;

  constructor(
    name: string,
    jobName: string,
    trigger:
      | AfterJobTriggerConfig
      | NeverJobTriggerConfig
      | PeriodicJobTriggerConfig
      | ScheduledJobTriggerConfig,
    config: JobScheduleConfig['config'] = {},
    allowParallelRun: boolean = false
  ) {
    this.name = name;
    this.jobName = jobName;
    this.config = config;
    this.allowParallelRun = allowParallelRun;
    this.trigger = trigger;
  }
}

@SubConfigClass({softReadonly: true})
export class ServerJobConfig {
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Max saved progress`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Job history size.`
  })
  maxSavedProgress: number = 20;
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Processing batch size`,
        priority: ConfigPriority.underTheHood
      },
    description: $localize`Jobs load this many photos or videos from the DB for processing at once.`
  })
  mediaProcessingBatchSize: number = 1000;
  @ConfigProperty({
    type: 'array',
    arrayType: JobScheduleConfig,
    tags: {
      name: $localize`Scheduled jobs`,
      priority: ConfigPriority.advanced
    }
  })
  scheduled: JobScheduleConfig[] = [
    new JobScheduleConfig(
      DefaultsJobs[DefaultsJobs.Indexing],
      DefaultsJobs[DefaultsJobs.Indexing],
      new NeverJobTriggerConfig(),
      {indexChangesOnly: true, folder: ''} // set config explicitly, so it is not undefined on the UI
    ),
    new JobScheduleConfig(
      DefaultsJobs[DefaultsJobs['Album Cover Filling']],
      DefaultsJobs[DefaultsJobs['Album Cover Filling']],
      new AfterJobTriggerConfig(DefaultsJobs[DefaultsJobs['Indexing']]),
      {}
    ),
    new JobScheduleConfig(
      DefaultsJobs[DefaultsJobs['Photo Converting']],
      DefaultsJobs[DefaultsJobs['Photo Converting']],
      new AfterJobTriggerConfig(DefaultsJobs[DefaultsJobs['Album Cover Filling']]),
      {sizes: [320], maxVideoSize: 800, indexedOnly: true}
    ),
    new JobScheduleConfig(
      DefaultsJobs[DefaultsJobs['Video Converting']],
      DefaultsJobs[DefaultsJobs['Video Converting']],
      new AfterJobTriggerConfig(DefaultsJobs[DefaultsJobs['Photo Converting']]),
      {indexedOnly: true}
    ),
    new JobScheduleConfig(
      DefaultsJobs[DefaultsJobs['GPX Compression']],
      DefaultsJobs[DefaultsJobs['GPX Compression']],
      new AfterJobTriggerConfig(DefaultsJobs[DefaultsJobs['Video Converting']]),
      {indexedOnly: true}
    ),
    new JobScheduleConfig(
      DefaultsJobs[DefaultsJobs['Temp Folder Cleaning']],
      DefaultsJobs[DefaultsJobs['Temp Folder Cleaning']],
      new AfterJobTriggerConfig(DefaultsJobs[DefaultsJobs['GPX Compression']]),
      {indexedOnly: true}
    ),
  ];
}

@SubConfigClass({softReadonly: true})
export class VideoTranscodingConfig {
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Bit rate`,
        priority: ConfigPriority.advanced,
        unit: 'bps'
      },
    description: $localize`Target bit rate of the output video will be scaled down to this. This should be less than the upload rate of your home server.`
  })
  bitRate: number = 5 * 1024 * 1024;
  @ConfigProperty({
    type: 'unsignedInt',
    tags:
      {
        name: $localize`Resolution`,
        priority: ConfigPriority.advanced,
        uiOptions: [720, 1080, 1440, 2160, 4320],
        unit: 'px'
      },
    description: $localize`The height of the output video will be scaled down to this, while keeping the aspect ratio.`
  })
  resolution: videoResolutionType = 720;
  @ConfigProperty({
    type: 'positiveFloat',
    tags:
      {
        name: $localize`FPS`,
        priority: ConfigPriority.underTheHood,
        uiOptions: [24, 25, 30, 48, 50, 60]
      },
    description: $localize`Target frame per second (fps) of the output video will be scaled down to this.`
  })
  fps: number = 25;
  @ConfigProperty({
    type: 'string',
    tags:
      {
        name: $localize`Format`,
        priority: ConfigPriority.advanced,
        uiOptions: ['mp4', 'webm']
      }
  })
  format: videoFormatType = 'mp4';
  @ConfigProperty({
    type: 'string',
    tags:
      {
        name: $localize`MP4 codec`,
        priority: ConfigPriority.underTheHood,
        uiOptions: ['libx264', 'libx265'],
        relevant: (c: VideoTranscodingConfig) => c.format === 'mp4'
      }
  })
  mp4Codec: videoCodecType = 'libx264';
  @ConfigProperty({
    type: 'string',
    tags:
      {
        name: $localize`Webm Codec`,
        priority: ConfigPriority.underTheHood,
        uiOptions: ['libvpx', 'libvpx-vp9'],
        relevant: (c: VideoTranscodingConfig) => c.format === 'webm'
      }
  })
  webmCodec: videoCodecType = 'libvpx';
  @ConfigProperty({
    type: 'unsignedInt', max: 51,
    tags:
      {
        name: $localize`CRF`,
        priority: ConfigPriority.underTheHood,
      },
    description: $localize`The range of the Constant Rate Factor (CRF) scale is 0–51, where 0 is lossless, 23 is the default, and 51 is worst quality possible.`,

  })
  crf: number = 23;
  @ConfigProperty({
    type: FFmpegPresets,
    tags:
      {
        name: $localize`Preset`,
        priority: ConfigPriority.advanced,
      },
    description: $localize`A preset is a collection of options that will provide a certain encoding speed to compression ratio. A slower preset will provide better compression (compression is quality per filesize).`,
  })
  preset: FFmpegPresets = FFmpegPresets.medium;

  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags: {
      name: $localize`Custom Output Options`,
      priority: ConfigPriority.underTheHood,
      hint: '-pass 2;-minrate 1M;-maxrate 1M;-bufsize 2M',
      uiAllowSpaces: true
    },
    description: $localize`It will be sent to ffmpeg as it is, as custom output options.`,
  })
  customOutputOptions: string[] = [];

  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags: {
      name: $localize`Custom Input Options`,
      priority: ConfigPriority.underTheHood,
      hint: '-option1; -option2 param2; -option3; -option4 param4',
      githubIssue: 592,
      uiAllowSpaces: true
    },
    description: $localize`It will be sent to ffmpeg as it is, as custom input options.`,
  })
  customInputOptions: string[] = [];

}

@SubConfigClass({softReadonly: true})
export class ServerVideoConfig extends ClientVideoConfig {
  @ConfigProperty({
    type: VideoTranscodingConfig,
    tags: {
      name: $localize`Video transcoding`,
      priority: ConfigPriority.advanced,
      uiDisabled: (sb: ClientVideoConfig) => !sb.enabled
    },
    description: $localize`To ensure smooth video playback, video transcoding is recommended to a lower bit rate than the server's upload rate.   The transcoded videos will be saved to the thumbnail folder.  You can trigger the transcoding manually, but you can also create an automatic encoding job in advanced settings mode.`
  })
  transcoding: VideoTranscodingConfig = new VideoTranscodingConfig();
}


@SubConfigClass({softReadonly: true})
export class ServerAlbumCoverConfig {
  @ConfigProperty({
    type: 'object',
    tags: {
      name: $localize`Cover Filter query`,
      uiResetNeeded: {db: true},
      priority: ConfigPriority.advanced,
      uiType: 'SearchQuery'
    },
    description: $localize`Filters the sub-folders with this search query. If filter results no photo, the app will search again without the filter.`,
  })
  SearchQuery: SearchQueryDTO = {
    type: SearchQueryTypes.any_text,
    value: '',
  } as TextSearch;

  @ConfigProperty({
    type: 'array',
    arrayType: ClientSortingConfig,
    tags: {
      name: $localize`Cover Sorting`,
      uiResetNeeded: {db: true},
      priority: ConfigPriority.advanced
    },
    constraint: {
      assert: (v: ClientSortingConfig[]) => {
        // random should stand on its own
        return !Array.isArray(v) || v.filter((s) => s.method == SortByTypes.Random).length == 0 || v.length == 1;
      },
      assertReason: 'Albums.Cover.Sorting config error: Random should stand on its own. You can\'t combine random with other sorting methods.',
    },
    description: $localize`If multiple cover is available sorts them by these methods and selects the first one. Using random sorting does not allow to use any other sorting method.`,
  })
  Sorting: ClientSortingConfig[] = [
    new ClientSortingConfig(SortByTypes.Rating, false),
    new ClientSortingConfig(SortByTypes.Date, false),
    new ClientSortingConfig(SortByTypes.PersonCount, false)
  ];
}

@SubConfigClass({softReadonly: true})
export class ServerMediaConfig extends ClientMediaConfig {
  @ConfigProperty({

    type: 'string',
    tags: {
      name: $localize`Images folder`,
      priority: ConfigPriority.basic,
      uiResetNeeded: {server: true},
      dockerSensitive: true
    },
    description: $localize`Images are loaded from this folder (read permission required)`,

  })
  folder: string = 'demo/images';
  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Temp folder`,
      uiResetNeeded: {server: true},
      priority: ConfigPriority.basic,
      dockerSensitive: true
    },
    description: $localize`Thumbnails, converted photos, videos will be stored here (write permission required)`,
  })
  tempFolder: string = 'demo/tmp';

  @ConfigProperty({
    type: ServerVideoConfig,
    tags: {
      name: $localize`Video`,
      uiIcon: 'ionVideocamOutline',
      priority: ConfigPriority.advanced,
      uiJob: [
        {
          job: DefaultsJobs[DefaultsJobs['Video Converting']],
          relevant: (c: ClientConfig) => c.Media.Video.enabled
        }]
    },
    description: $localize`Video support uses ffmpeg. ffmpeg and ffprobe binaries need to be available in the PATH or the @ffmpeg-installer/ffmpeg and @ffprobe-installer/ffprobe optional node packages need to be installed.`
  })
  override Video: ServerVideoConfig = new ServerVideoConfig();
  @ConfigProperty({
    type: ServerPhotoConfig,
    tags: {
      name: $localize`Photo`,
      uiIcon: 'ionCameraOutline',
      priority: ConfigPriority.advanced,
      uiJob: [{job: DefaultsJobs[DefaultsJobs['Photo Converting']]}]
    }
  })
  override Photo: ServerPhotoConfig = new ServerPhotoConfig();
}

@SubConfigClass({softReadonly: true})
export class ServerServiceConfig extends ClientServiceConfig {
  @ConfigProperty({
    type: 'array',
    arrayType: 'string',
    tags: {
      secret: true,
      name: 'sessionSecret'
    }
  })
  sessionSecret: string[] = [];

  @ConfigProperty({
    type: 'unsignedInt',
    tags: {
      name: $localize`Session Timeout`,
      priority: ConfigPriority.underTheHood,
      unit: 'ms'
    },
    description: $localize`Users kept logged in for this long time.`,
  })
  sessionTimeout: number = 1000 * 60 * 60 * 24 * 7; // in ms

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Trust Proxy`,
      priority: ConfigPriority.underTheHood,
      githubIssue: 1014
    },
    description: $localize`Which reverse proxies to trust for the client IP (X-Forwarded-For header), e.g. to log the real IP of failed logins for fail2ban. Behind a proxy on a private network (Docker, nginx, Nginx Proxy Manager) use "uniquelocal". "true" trusts every client, so anyone can fake their IP. For all valid values see: https://expressjs.com/en/guide/behind-proxies.html`,
  })
  trustProxy: string = 'false';

  @ConfigProperty({
    tags: {
      name: $localize`Port`,
      priority: ConfigPriority.advanced,
      uiResetNeeded: {server: true},
      dockerSensitive: true
    },
    description: $localize`Port number. Port 80 is usually what you need.`,
    type: 'unsignedInt', envAlias: 'PORT', min: 0, max: 65535
  })
  port: number = 80;

  @ConfigProperty({
    type: 'string',
    tags: {
      name: $localize`Host`,
      priority: ConfigPriority.advanced,
      uiResetNeeded: {server: true},
      dockerSensitive: true
    },
    description: $localize`Server will accept connections from this IPv6 or IPv4 address.`,
  })
  host: string = '0.0.0.0';

  @ConfigProperty({
    type: ServerLogConfig,
    tags: {
      name: $localize`Logs`,
      priority: ConfigPriority.advanced,
    }
  })
  Log: ServerLogConfig = new ServerLogConfig();
}


@SubConfigClass({softReadonly: true})
export class ServerEnvironmentConfig {
  @ConfigProperty({type: 'string', volatile: true})
  upTime: string | undefined;
  @ConfigProperty({type: 'string', volatile: true})
  appVersion: string | undefined;
  @ConfigProperty({type: 'string', volatile: true})
  buildTime: string | undefined;
  @ConfigProperty({type: 'string', volatile: true})
  buildCommitHash: string | undefined;
  @ConfigProperty({type: 'boolean', volatile: true})
  isDocker: boolean | undefined;
}


@SubConfigClass({softReadonly: true})
export class ServerUploadConfig extends ClientUploadConfig {
}

@SubConfigClass<TAGS>({softReadonly: true})
export class ServerConfig extends ClientConfig {

  @ConfigProperty({type: ServerEnvironmentConfig, volatile: true})
  Environment: ServerEnvironmentConfig = new ServerEnvironmentConfig();

  @ConfigProperty({
    type: ServerServiceConfig,
    tags: {
      name: $localize`Server`,
      uiIcon: 'ionCloudOutline'
    },
  })
  override Server: ServerServiceConfig = new ServerServiceConfig();

  @ConfigProperty({
    type: ServerDataBaseConfig,
    tags: {
      name: $localize`Database`,
      uiIcon: 'ionServerOutline'
    }
  })
  Database: ServerDataBaseConfig = new ServerDataBaseConfig();

  @ConfigProperty({
    type: ServerUserConfig,
    tags: {
      name: $localize`Users`,
      uiIcon: 'ionPersonOutline'
    },
  })
  override Users: ServerUserConfig = new ServerUserConfig();

  @ConfigProperty({
    type: ServerIndexingConfig,
    tags: {
      name: $localize`Indexing`,
      uiIcon: 'ionFileTrayFullOutline',
      uiJob: [
        {
          job: DefaultsJobs[DefaultsJobs.Indexing],
          description: $localize`If you add a new folder to your gallery, the site indexes it automatically.  If you would like to trigger indexing manually, click index button. (Note: search only works among the indexed directories.)`
        }, {
          job: DefaultsJobs[DefaultsJobs['Gallery Reset']],
          hideProgress: true
        }]
    }
  })
  Indexing: ServerIndexingConfig = new ServerIndexingConfig();

  @ConfigProperty({
    type: ServerMediaConfig,
    tags: {
      name: $localize`Media`,
      uiIcon: 'ionImagesOutline'
    },
  })
  override Media: ServerMediaConfig = new ServerMediaConfig();

  @ConfigProperty({
    type: ServerMetaFileConfig,
    tags: {
      name: $localize`Meta file`,
      uiIcon: 'ionDocumentOutline'
    },
  })
  override MetaFile: ServerMetaFileConfig = new ServerMetaFileConfig();

  @ConfigProperty({
    type: ServerAlbumCoverConfig,
    tags: {
      name: $localize`Album cover`,
      uiIcon: 'ionImageOutline',
      githubIssue: 679,
      uiJob: [
        {
          job: DefaultsJobs[DefaultsJobs['Album Cover Filling']],
        }, {
          job: DefaultsJobs[DefaultsJobs['Album Cover Reset']],
          hideProgress: true
        }]
    },
    description: $localize`Specify a search query and sorting that the app can use to pick the best photo for an album and folder cover. There is no way to manually pick folder and album cover in the app. You can tag some of your photos with 'cover' and set that as search query or rate them to 5 and set sorting to descending by rating.`
  })
  AlbumCover: ServerAlbumCoverConfig = new ServerAlbumCoverConfig();

  @ConfigProperty({
    type: ServerSharingConfig,
    tags: {
      name: $localize`Sharing`,
      uiIcon: 'ionShareSocialOutline'
    },
  })
  override Sharing: ServerSharingConfig = new ServerSharingConfig();

  @ConfigProperty({
    type: ServerDuplicatesConfig,
    tags: {
      name: $localize`Duplicates`,
      uiIcon: 'ionCopyOutline'
    }
  })
  Duplicates: ServerDuplicatesConfig = new ServerDuplicatesConfig();

  @ConfigProperty({
    type: MessagingConfig,
    tags: {
      name: $localize`Messaging`,
      uiIcon: 'ionChatboxOutline',
      githubIssue: 683
    },
    description: $localize`The App can send messages (like photos on the same day a year ago. aka: "Top Pick"). Here you can configure the delivery method.`
  })
  Messaging: MessagingConfig = new MessagingConfig();


  @ConfigProperty({
    type: ServerExtensionsConfig,
    tags: {
      name: $localize`Extensions`,
      uiIcon: 'ionExtensionPuzzleOutline'
    }
  })
  override Extensions: ServerExtensionsConfig = new ServerExtensionsConfig();

  @ConfigProperty({
    type: ServerUploadConfig,
    tags: {
      name: $localize`Upload`,
      uiIcon: 'ionCloudUploadOutline'
    }
  })
  override Upload: ServerUploadConfig = new ServerUploadConfig();

  @ConfigProperty({
    type: ServerJobConfig,
    tags: {
      name: $localize`Jobs`,
      uiIcon: 'ionPlayOutline'
    }
  })
  Jobs: ServerJobConfig = new ServerJobConfig();
}

