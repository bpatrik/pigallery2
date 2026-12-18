import {expect} from 'chai';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {ErrorCodes, ErrorDTO} from '../../../../../src/common/entities/Error';
import {SettingsMWs} from '../../../../../src/backend/middlewares/admin/SettingsMWs';
import {ServerUserConfig} from '../../../../../src/common/config/private/PrivateConfig';
import {Config} from '../../../../../src/common/config/private/Config';
import {UserRoles} from '../../../../../src/common/entities/UserDTO';
import {ExtensionConfigWrapper} from '../../../../../src/backend/model/extension/config/ExtensionConfigWrapper';
import {ConfigClassBuilder} from 'typeconfig/node';
import {DBTestHelper} from '../../../DBTestHelper';
import {TestHelper} from '../../../../TestHelper';
import {ThemesConfig} from '../../../../../src/common/config/public/ClientConfig';


declare let describe: any;
declare const it: any;
declare const after: any;
declare const beforeEach: any;
declare const afterEach: any;
const tmpDescribe = describe;
describe = DBTestHelper.describe();

describe('Settings middleware', (sqlHelper: DBTestHelper) => {
  before(TestHelper.resetConfig);
  describe = tmpDescribe;

  beforeEach(sqlHelper.initDB);
  after(sqlHelper.clearDB);

  it('should save empty enforced users settings', (done: (err?: any) => void) => {
    const req: any = {
      session: {context: {user: {role: UserRoles.Admin}}},
      sessionOptions: {},
      query: {},
      params: {},
      body: {
        settingsPath: 'Users',
        settings: ConfigClassBuilder.attachPrivateInterface(new ServerUserConfig()).toJSON()
      }
    };
    req.body.settings.enforcedUsers = [];
    const next: any = (err: ErrorDTO) => {
      try {
        expect(err).to.be.undefined;
        expect(Config.Users.enforcedUsers.length).to.be.equal(0);
        done();
      } catch (err) {
        console.error(err);
        done(err);
      }
    };
    SettingsMWs.updateSettings(req, null!, next);


  });
  it('should save enforced users settings', (done: (err?: any) => void) => {

    const req: any = {
      session: {context: {user: {role: UserRoles.Admin}}},
      sessionOptions: {},
      query: {},
      params: {},
      body: {
        settingsPath: 'Users',
        settings: {
          enforcedUsers: [],
          authenticationRequired: false,
          unAuthenticatedUserRole: UserRoles.User
        }
      }
    };

    req.body.settings.enforcedUsers = [{name: 'Apple', password: 'Apple pass', role: UserRoles.User}];

    const next2: any = () => {
      try {
        expect(Config.Users.enforcedUsers.length).to.be.equal(1);
        expect(Config.Users.enforcedUsers[0].name).to.be.equal('Apple');
        expect(Config.Users.enforcedUsers.length).to.be.equal(1);
        ExtensionConfigWrapper.original().then((cfg) => {
          try {
            expect(cfg.Users.enforcedUsers.length).to.be.equal(1);
            expect(cfg.Users.enforcedUsers[0].name).to.be.equal('Apple');
            done();
          } catch (err) {
            console.error(err);
            done(err);
          }
        }).catch(done);
      } catch (err) {
        console.error(err);
        done(err);
      }
    };
    SettingsMWs.updateSettings(req, null!, next2);

  });

  // typeconfig validates the values and ConfigDiagnostics.testConfig checks them (both have their own tests);
  // this only checks that the middleware applies and saves nothing when they reject the settings
  it('should not change or save the config when the settings are rejected', async () => {
    const before = Config.Media.folder;
    const media = ConfigClassBuilder.attachPrivateInterface(Config.Media).toJSON({skipTags: {secret: true}}) as Record<string, unknown>;
    const req: any = {
      session: {context: {user: {role: UserRoles.Admin}}}, sessionOptions: {}, query: {}, params: {},
      body: {settingsPath: 'Media', settings: {...media, folder: path.join(TestHelper.TMP_DIR, 'not-existing-images-folder')}}
    };
    const err = await new Promise<ErrorDTO | undefined>((resolve) => {
      SettingsMWs.updateSettings(req, null!, resolve as any).catch(resolve);
    });
    expect(err).to.be.instanceOf(ErrorDTO);
    expect(err!.code).to.equal(ErrorCodes.SETTINGS_ERROR);
    expect(Config.Media.folder).to.equal(before);
    expect((await ExtensionConfigWrapper.original()).Media.folder).to.equal(before);
  });

  it('should refuse a log file name of only spaces', async () => {
    const server = ConfigClassBuilder.attachPrivateInterface(Config.Server).toJSON({skipTags: {secret: true}}) as Record<string, any>;
    const save = (file: string): Promise<ErrorDTO | undefined> => {
      const req: any = {
        session: {context: {user: {role: UserRoles.Admin}}}, sessionOptions: {}, query: {}, params: {},
        body: {settingsPath: 'Server', settings: {...server, Log: {...server['Log'], file}}}
      };
      return new Promise<ErrorDTO | undefined>((resolve) => {
        SettingsMWs.updateSettings(req, null!, resolve as any).catch(resolve);
      });
    };

    const err = await save(' ');
    expect(err).to.be.instanceOf(ErrorDTO);
    expect(err!.message).to.contain('Server.Log.file');
    expect(Config.Server.Log.file).to.equal('');
    expect((await ExtensionConfigWrapper.original()).Server.Log.file).to.equal('');

    expect(await save('')).to.be.undefined;
  });

  describe('roles above the own one', () => {
    afterEach(TestHelper.resetConfig);

    const save = (settingsPath: string, settings: object, role: UserRoles): Promise<ErrorDTO | undefined> => {
      const req: any = {
        session: {context: {user: {role}}}, sessionOptions: {}, query: {}, params: {},
        body: {settingsPath, settings}
      };
      return new Promise<ErrorDTO | undefined>((resolve) => {
        SettingsMWs.updateSettings(req, null!, resolve as any).catch(resolve);
      });
    };
    const toJSON = (config: object) =>
      ConfigClassBuilder.attachPrivateInterface(config).toJSON({skipTags: {secret: true}}) as Record<string, any>;

    // typeconfig turns the name of a role and a number in a string into the number
    for (const role of [UserRoles.Developer, 'Developer', '5']) {
      it('should be refused when sent as ' + JSON.stringify(role), async () => {
        const users = toJSON(Config.Users);
        const refused = [
          await save('Users', {...users, enforcedUsers: [{name: 'dev', password: 'pass', role}]}, UserRoles.Admin),
          await save('Users', {...users, unAuthenticatedUserRole: role}, UserRoles.Admin),
          await save('Users', {...users, oidc: {...users['oidc'], autoCreateUserRole: role}}, UserRoles.Admin),
          await save('Album', {...toJSON(Config.Album), writeAccessMinRole: role}, UserRoles.Admin)
        ];

        for (const err of refused) {
          expect(err?.message).to.contain('to a role above your own (Admin)');
        }
        expect(Config.Users.enforcedUsers.map(u => u.name)).to.not.include('dev');
        expect((await ExtensionConfigWrapper.original()).Users.enforcedUsers.map(u => u.name)).to.not.include('dev');
      });
    }

    it('should be saved as a number when a Developer sends the name of the role', async () => {
      const err = await save('Album', {...toJSON(Config.Album), writeAccessMinRole: 'Developer'}, UserRoles.Developer);
      expect(err).to.be.undefined;
      expect(Config.Album.writeAccessMinRole).to.equal(UserRoles.Developer);
    });
  });

  it('should not let the settings change or delete a built-in theme', async () => {
    const gallery = ConfigClassBuilder.attachPrivateInterface(Config.Gallery).toJSON({skipTags: {secret: true}}) as any;
    gallery.Themes.availableThemes = [{name: 'classic', theme: 'changed'}, {name: 'mine', theme: 'a {}'}];
    const req: any = {
      session: {context: {user: {role: UserRoles.Admin}}}, sessionOptions: {}, query: {}, params: {},
      body: {settingsPath: 'Gallery', settings: gallery}
    };
    const err = await new Promise<ErrorDTO | undefined>((resolve) => {
      SettingsMWs.updateSettings(req, null!, resolve as any).catch(resolve);
    });
    expect(err).to.be.undefined;
    const expected = [
      ...ThemesConfig.BUILT_IN_THEMES.map(th => ({name: th.name, theme: th.theme})),
      {name: 'mine', theme: 'a {}'}
    ];
    const themes = (cfg: { Gallery: { Themes: { availableThemes: { name?: string, theme?: string }[] } } }) =>
      cfg.Gallery.Themes.availableThemes.map(th => ({name: th.name, theme: th.theme}));
    expect(themes(Config)).to.deep.equal(expected);
    expect(themes(await ExtensionConfigWrapper.original())).to.deep.equal(expected);
  });

  describe('config.json', () => {
    let configPath: string;
    let file: string | null;

    const saveMap = async (): Promise<ErrorDTO | undefined> => {
      const map = ConfigClassBuilder.attachPrivateInterface(Config.Map).toJSON({skipTags: {secret: true}}) as Record<string, unknown>;
      const req: any = {
        session: {context: {user: {role: UserRoles.Admin}}}, sessionOptions: {}, query: {}, params: {},
        body: {settingsPath: 'Map', settings: {...map, maxPreviewMarkers: 33}}
      };
      return new Promise<ErrorDTO | undefined>((resolve) => {
        SettingsMWs.updateSettings(req, null!, resolve as any).catch(resolve);
      });
    };

    beforeEach(async () => {
      configPath = (ConfigClassBuilder.attachPrivateInterface(await ExtensionConfigWrapper.original()).__options as { configPath: string }).configPath;
      file = fs.existsSync(configPath) ? fs.readFileSync(configPath, 'utf8') : null;
    });

    afterEach(() => {
      if (file === null) {
        fs.rmSync(configPath, {force: true});
      } else {
        fs.writeFileSync(configPath, file);
      }
    });

    // the app reads the file up to the first invalid value: saving would write the defaults over everything after it
    it('should not save over a config.json that it can\'t read fully, and tell the admin to fix it by hand', async () => {
      const broken = JSON.stringify({Map: {enabled: 'not a boolean'}, Jobs: {maxSavedProgress: 77}});
      fs.writeFileSync(configPath, broken);

      const err = await saveMap();

      expect(err).to.be.instanceOf(ErrorDTO);
      expect(err!.code).to.equal(ErrorCodes.SETTINGS_ERROR);
      expect(err!.message).to.contain('Map.enabled').and.to.contain('by hand');
      expect(fs.readFileSync(configPath, 'utf8')).to.equal(broken);
    });

    it('should not save over a config.json that is not a JSON', async () => {
      fs.writeFileSync(configPath, '{"Map": {');

      const err = await saveMap();

      expect(err).to.be.instanceOf(ErrorDTO);
      expect(fs.readFileSync(configPath, 'utf8')).to.equal('{"Map": {');
    });

    it('should save the settings on a first start, without a config.json', async () => {
      fs.rmSync(configPath, {force: true});

      const err = await saveMap();

      expect(err).to.be.undefined;
      expect(JSON.parse(fs.readFileSync(configPath, 'utf8')).Map.maxPreviewMarkers).to.equal(33);
    });
  });

});
