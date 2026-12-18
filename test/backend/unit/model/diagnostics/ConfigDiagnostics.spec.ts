import {NavigationLinkTypes} from '../../../../../src/common/config/Enums';
import {expect} from 'chai';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {ConfigDiagnostics} from '../../../../../src/backend/model/diagnostics/ConfigDiagnostics';
import {NavBarConfig, NavigationLinkConfig} from '../../../../../src/common/config/public/ClientConfig';
import {SearchListQuery, SearchQueryDTO, SearchQueryTypes, TextSearch} from '../../../../../src/common/entities/SearchQueryDTO';
import {Config} from '../../../../../src/common/config/private/Config';
import {SupportedFormats} from '../../../../../src/common/SupportedFormats';
import {MediaRendererInput, PhotoWorker} from '../../../../../src/backend/model/fileaccess/PhotoWorker';
import {NotificationDTO} from '../../../../../src/common/entities/NotificationDTO';
import {DefaultsJobs} from '../../../../../src/common/entities/job/JobDTO';
import {DirectorySearchConfig, JobScheduleConfig, NeverJobTriggerConfig} from '../../../../../src/common/config/private/PrivateConfig';
import {SQLConnection} from '../../../../../src/backend/model/database/SQLConnection';
import {ProjectPath} from '../../../../../src/backend/ProjectPath';
import {TestHelper} from '../../../../TestHelper';
import {NotificationManager} from '../../../../../src/backend/model/NotifocationManager';

declare const describe: any;
declare const it: any;
declare const beforeEach: any;
declare const afterEach: any;

describe('ConfigDiagnostics', () => {
  before(TestHelper.resetConfig);

  const validQuery = {type: SearchQueryTypes.any_text, value: 'cat'} as TextSearch;

  const navBar = (links: NavigationLinkConfig[]): NavBarConfig => {
    const nb = new NavBarConfig();
    nb.links = links;
    return nb;
  };

  describe('testNavigationLink', () => {

    it('should accept the built-in link types', () => {
      for (const t of [NavigationLinkTypes.gallery, NavigationLinkTypes.albums, NavigationLinkTypes.faces]) {
        expect(() => ConfigDiagnostics.testNavigationLink(new NavigationLinkConfig(t))).to.not.throw();
      }
    });

    it('should accept a search link with a query', () => {
      const link = new NavigationLinkConfig(NavigationLinkTypes.search, 'Cats', validQuery);
      expect(() => ConfigDiagnostics.testNavigationLink(link)).to.not.throw();
    });

    it('should reject a search link without a query (#1176)', () => {
      const link = new NavigationLinkConfig(NavigationLinkTypes.search, 'Cats');
      expect(() => ConfigDiagnostics.testNavigationLink(link)).to.throw(/without a search query/);
    });

    it('should reject a search link with an invalid query', () => {
      const link = new NavigationLinkConfig(NavigationLinkTypes.search, 'Cats', {} as SearchQueryDTO);
      expect(() => ConfigDiagnostics.testNavigationLink(link)).to.throw();
    });

    it('should reject an url link without an url', () => {
      expect(() => ConfigDiagnostics.testNavigationLink(new NavigationLinkConfig(NavigationLinkTypes.url, 'Home')))
        .to.throw(/without an url/);
      expect(() => ConfigDiagnostics.testNavigationLink(new NavigationLinkConfig(NavigationLinkTypes.url, 'Home', undefined, '  ')))
        .to.throw(/without an url/);
      expect(() => ConfigDiagnostics.testNavigationLink(new NavigationLinkConfig(NavigationLinkTypes.url, 'Home', undefined, 'github.com')))
        .to.not.throw();
    });

    it('should accept the link of a missing extension page, but not a link without a page', () => {
      const link = (extensionId?: string, extensionPageId?: string): NavigationLinkConfig =>
        new NavigationLinkConfig(NavigationLinkTypes.extensionPage, undefined, undefined, undefined, extensionId, extensionPageId);
      expect(() => ConfigDiagnostics.testNavigationLink(link('not installed', 'timeline'))).to.not.throw();
      for (const l of [link(), link('ext'), link(undefined, 'timeline'), link('', '')]) {
        expect(() => ConfigDiagnostics.testNavigationLink(l)).to.throw(/without a page/);
      }
    });

    it('should reject an unknown link type', () => {
      expect(() => ConfigDiagnostics.testNavigationLink({type: 99} as unknown as NavigationLinkConfig))
        .to.throw(/unknown type/);
      expect(() => ConfigDiagnostics.testNavigationLink(null!)).to.throw(/unknown type/);
    });
  });

  describe('testNavBarConfig', () => {

    it('should accept the default navbar', async () => {
      await ConfigDiagnostics.testNavBarConfig(new NavBarConfig());
    });

    it('should name the invalid link', async () => {
      const nb = navBar([
        new NavigationLinkConfig(NavigationLinkTypes.gallery),
        new NavigationLinkConfig(NavigationLinkTypes.search),
      ]);
      let error: Error = null!;
      try {
        await ConfigDiagnostics.testNavBarConfig(nb);
      } catch (e) {
        error = e as Error;
      }
      expect(error).to.not.equal(null);
      expect(error.message).to.contain('NavBar link #2');
    });
  });

  describe('testUsersConfig', () => {
    beforeEach(TestHelper.resetConfig);
    afterEach(TestHelper.resetConfig);

    const empty = {type: SearchQueryTypes.any_text, value: ''} as TextSearch;
    const or = (...list: SearchQueryDTO[]): SearchListQuery => ({type: SearchQueryTypes.OR, list});

    it('should accept the default, an empty and a valid allow and block query', () => {
      expect(() => ConfigDiagnostics.testUsersConfig(Config)).to.not.throw();
      for (const key of ['allowQuery', 'blockQuery'] as const) {
        for (const q of [empty, validQuery, or(validQuery, {type: SearchQueryTypes.keyword, value: 'dog'} as TextSearch)]) {
          Config.Users[key] = q;
          expect(() => ConfigDiagnostics.testUsersConfig(Config), key + JSON.stringify(q)).to.not.throw();
        }
      }
    });

    it('should refuse an allow or block query with empty brackets', () => {
      for (const [key, name] of [['allowQuery', 'Media allow list'], ['blockQuery', 'Media block list']] as const) {
        for (const q of [or(), or(validQuery, empty), or(validQuery, or())]) {
          Config.Users[key] = q;
          expect(() => ConfigDiagnostics.testUsersConfig(Config), key + JSON.stringify(q)).to.throw(name);
        }
        Config.Users[key] = empty;
      }
    });
  });

  describe('app start', () => {

    beforeEach(() => {
      TestHelper.resetConfig();
      fs.mkdirSync(TestHelper.TMP_DIR, {recursive: true});
      Config.Database.dbFolder = TestHelper.TMP_DIR;
      Config.Media.tempFolder = path.join(TestHelper.TMP_DIR, 'tmp');
      ProjectPath.reset();
    });

    afterEach(async () => {
      await SQLConnection.close();
      fs.rmSync(TestHelper.TMP_DIR, {recursive: true, force: true});
      TestHelper.resetConfig();
      ProjectPath.reset();
    });

    it('should keep the broken global allow and block lists and notify the admins', async () => {
      const listNotifications = (): NotificationDTO[] =>
        NotificationManager.notifications.filter(n => n.message.includes('allow or block lists'));
      const before = listNotifications().length;
      await ConfigDiagnostics.runDiagnostics();
      expect(listNotifications().length).to.equal(before);

      const query: SearchListQuery = {type: SearchQueryTypes.OR, list: [validQuery, {type: SearchQueryTypes.AND, list: []} as SearchListQuery]};
      for (const [key, value, name] of [
        ['allowQuery', query, 'Media allow list'],
        ['blockQuery', query, 'Media block list'],
        ['allowDirectoryList', [new DirectorySearchConfig('')], 'Directory allow list'],
        ['blockDirectoryList', [new DirectorySearchConfig('')], 'Directory block list']
      ] as const) {
        TestHelper.resetConfig();
        Config.Database.dbFolder = TestHelper.TMP_DIR;
        Config.Media.tempFolder = path.join(TestHelper.TMP_DIR, 'tmp');
        Object.assign(Config.Users, {[key]: value});
        const saved = JSON.stringify(Config.Users[key]);
        const count = listNotifications().length;

        await ConfigDiagnostics.runDiagnostics();

        // without the list, everyone would see everything
        expect(JSON.stringify(Config.Users[key]), key).to.equal(saved);
        expect(listNotifications().length, key).to.equal(count + 1);
        expect(listNotifications().pop()!.details, key).to.contain(name);
      }
    });

    it('should keep all schedules at start, also a second one of a job and one of a missing job', async () => {
      const indexing = DefaultsJobs[DefaultsJobs.Indexing];
      Config.Jobs.scheduled = [
        new JobScheduleConfig(indexing, indexing, new NeverJobTriggerConfig()),
        new JobScheduleConfig(indexing + ' 2', indexing, new NeverJobTriggerConfig()),
        // e.g. the job of an extension that is switched off
        new JobScheduleConfig('Missing', 'Missing', new NeverJobTriggerConfig())
      ];
      await ConfigDiagnostics.testConfig(Config); // saving the settings
      await ConfigDiagnostics.runDiagnostics(); // app start
      expect(Config.Jobs.scheduled.map(s => s.name)).to.deep.equal([indexing, indexing + ' 2', 'Missing']);
    });
  });

  describe('removeInvalidNavigationLinks', () => {

    it('should only drop the invalid links', () => {
      const nb = navBar([
        new NavigationLinkConfig(NavigationLinkTypes.search),
        new NavigationLinkConfig(NavigationLinkTypes.albums),
        new NavigationLinkConfig(NavigationLinkTypes.search, 'Cats', validQuery),
      ]);
      ConfigDiagnostics.removeInvalidNavigationLinks(nb);
      expect(nb.links.map(l => l.type)).to.deep.equal([NavigationLinkTypes.albums, NavigationLinkTypes.search]);
    });

    it('should restore the default links if none is valid (#1176)', () => {
      const nb = navBar([new NavigationLinkConfig(NavigationLinkTypes.search)]);
      ConfigDiagnostics.removeInvalidNavigationLinks(nb);
      expect(nb.links.map(l => l.type)).to.deep.equal(new NavBarConfig().links.map(l => l.type));
    });
  });

  describe('testLibvipsVersion', () => {

    it('should accept a libvips that is as new as sharp needs', () => {
      expect(() => ConfigDiagnostics.testLibvipsVersion('>=8.16.1', '8.16.1')).to.not.throw();
    });

    it('should accept a newer libvips than sharp needs', () => {
      expect(() => ConfigDiagnostics.testLibvipsVersion('>=8.16.1', '8.16.2')).to.not.throw();
      expect(() => ConfigDiagnostics.testLibvipsVersion('>=8.16.1', '8.18.0')).to.not.throw();
      expect(() => ConfigDiagnostics.testLibvipsVersion('>=8.16.1', '9.0.0')).to.not.throw();
      expect(() => ConfigDiagnostics.testLibvipsVersion('>=8.9.1', '8.10.0')).to.not.throw();
    });

    it('should reject an older libvips than sharp needs', () => {
      expect(() => ConfigDiagnostics.testLibvipsVersion('>=8.17.3', '8.17.2')).to.throw(/8\.17\.3.*8\.17\.2/);
      expect(() => ConfigDiagnostics.testLibvipsVersion('>=8.17.3', '8.16.1')).to.throw(/8\.17\.3.*8\.16\.1/);
      expect(() => ConfigDiagnostics.testLibvipsVersion('>=8.17.3', '7.99.99')).to.throw(/8\.17\.3.*7\.99\.99/);
      expect(() => ConfigDiagnostics.testLibvipsVersion('>=8.10.0', '8.9.1')).to.throw(/8\.10\.0.*8\.9\.1/);
    });

    it('should reject a version that it cannot read', () => {
      expect(() => ConfigDiagnostics.testLibvipsVersion('>=8.16.1', '')).to.throw();
      expect(() => ConfigDiagnostics.testLibvipsVersion('', '8.16.1')).to.throw();
    });
  });

  describe('testImageFolder', () => {

    it('should accept a readable folder', async () => {
      await ConfigDiagnostics.testImageFolder(__dirname);
    });

    it('should reject a missing folder with an Error that names it', async () => {
      const folder = path.join(__dirname, 'not-existing-images');
      let error: unknown = null;
      try {
        await ConfigDiagnostics.testImageFolder(folder);
      } catch (e) {
        error = e;
      }
      expect(error).to.be.instanceOf(Error);
      expect((error as Error).message).to.contain(folder);
    });
  });

  describe('testSharp', () => {

    it('should pass with the installed sharp and its libvips', async () => {
      await ConfigDiagnostics.testSharp();
    });
  });

  describe('removeUnsupportedPhotoExtensions', () => {
    const originalRender = PhotoWorker.renderFromImage;
    const originalFormats = Config.Media.Photo.supportedFormats.slice();

    afterEach(() => {
      PhotoWorker.renderFromImage = originalRender;
      Config.Media.Photo.supportedFormats = originalFormats.slice();
      SupportedFormats.init(Config);
    });

    it('should remove the formats that cannot be rendered from the supported formats', async () => {
      // pretend that png cannot be rendered
      PhotoWorker.renderFromImage = async (input: MediaRendererInput): Promise<void> => {
        if (input.mediaPath.endsWith('.png')) {
          throw new Error('unsupported');
        }
      };
      Config.Media.Photo.supportedFormats = ['jpg', 'png'];
      SupportedFormats.init(Config);

      await ConfigDiagnostics.removeUnsupportedPhotoExtensions(Config.Media.Photo);

      expect(Config.Media.Photo.supportedFormats).to.deep.equal(['jpg']);
      expect(SupportedFormats.Photos).to.deep.equal(['jpg']);
      expect(SupportedFormats.WithDots.Photos).to.deep.equal(['.jpg']);
    });
  });
});
