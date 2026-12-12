import {expect} from 'chai';
import * as fs from 'node:fs';
import * as path from 'node:path';
import AdmZip from 'adm-zip';
import {ConfigClassBuilder} from 'typeconfig/node';
import {DatabaseType, NavigationLinkTypes} from '../../../../../../src/common/config/Enums';
import {NavigationLinkConfig} from '../../../../../../src/common/config/public/ClientConfig';
import {ServerExtensionsEntryConfig} from '../../../../../../src/common/config/private/subconfigs/ServerExtensionsConfig';
import {Config} from '../../../../../../src/common/config/private/Config';
import {UserRoles} from '../../../../../../src/common/entities/UserDTO';
import {ErrorDTO} from '../../../../../../src/common/entities/Error';
import {ExtensionListItem} from '../../../../../../src/common/entities/extension/ExtensionListItem';
import {ProjectPath} from '../../../../../../src/backend/ProjectPath';
import {ObjectManagers} from '../../../../../../src/backend/model/ObjectManagers';
import {ExtensionManager} from '../../../../../../src/backend/model/extension/ExtensionManager';
import {ExtensionConfigTemplateLoader} from '../../../../../../src/backend/model/extension/config/ExtensionConfigTemplateLoader';
import {ConfigDiagnostics} from '../../../../../../src/backend/model/diagnostics/ConfigDiagnostics';
import {SettingsMWs} from '../../../../../../src/backend/middlewares/admin/SettingsMWs';
import {DBTestHelper} from '../../../../DBTestHelper';
import {TestHelper} from '../../../../../TestHelper';

// to help WebStorm to handle the test cases
declare let describe: any;
declare const before: any;
declare const beforeEach: any;
declare const afterEach: any;
declare const it: any;

describe('ExtensionPageLinks', () => {
  before(TestHelper.resetConfig);

  const sqlHelper = new DBTestHelper(DatabaseType.sqlite);
  // an accented name with characters that are special in urls
  const ID = 'Árvíz (tűrő)';
  const DEFAULT_TABS = ['gallery', 'albums', 'faces'];
  const extFolder = path.join(__dirname, 'tmp_ext_pages');
  const configPath = (ConfigClassBuilder.attachPrivateInterface(Config).__options as { configPath: string }).configPath;
  let em: ExtensionManager;

  const serverJs = (pages: string[], initFails = false): string => `
module.exports.init = async (ext) => {
  const element = ext.ui.addClientElement('page.mjs');
  for (const id of ${JSON.stringify(pages)}) {
    ext.ui.addPage({id, element, navLink: {name: id}});
  }
  ext.ui.addPage({id: 'no-tab', element});
  ${initFails ? 'throw new Error("init failed");' : ''}
};`;
  const writeExtension = (id: string, pages: string[], initFails = false): void => {
    fs.mkdirSync(path.join(extFolder, id), {recursive: true});
    fs.writeFileSync(path.join(extFolder, id, 'server.js'), serverJs(pages, initFails));
    fs.writeFileSync(path.join(extFolder, id, 'page.mjs'), 'export default class {}');
  };
  const removeFolder = (id: string): void => fs.rmSync(path.join(extFolder, id), {recursive: true, force: true});
  // the repository has one extension, with these pages
  const install = async (id: string, pages: string[]): Promise<void> => {
    em.installer.download = async () => {
      const zip = new AdmZip();
      zip.addFile('server.js', Buffer.from(serverJs(pages)));
      zip.addFile('page.mjs', Buffer.from('export default class {}'));
      const zipPath = path.join(extFolder, id + '.zip');
      zip.writeZip(zipPath);
      return {id, zipPath};
    };
    em.installer.repository.getExtensionList = async (): Promise<ExtensionListItem[]> => [];
    await em.installExtension(id);
  };

  const readFile = (): any => JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const tab = (l: NavigationLinkConfig | { type: string, extensionId?: string, extensionPageId?: string }): string => {
    const type = typeof l.type === 'string' ? l.type : NavigationLinkTypes[l.type];
    return type === 'extensionPage' ? l.extensionId + '/' + l.extensionPageId : type;
  };
  const tabs = (): string[] => Config.Gallery.NavBar.links.map(tab);
  const savedTabs = (): string[] => readFile().Gallery.NavBar.links.map(tab);
  const linkedPages = (id: string): string[] => (Config.Extensions.extensions[id] as ServerExtensionsEntryConfig).linkedPages;
  const expectTabs = (expected: string[]): void => {
    expect(tabs(), 'running config').to.deep.equal(expected);
    expect(savedTabs(), 'saved config').to.deep.equal(expected);
  };

  // loads the saved config and the extensions again, like a start of the app
  const restart = async (): Promise<void> => {
    await em.cleanUp();
    for (const key of [...Config.Extensions.extensions.keys()]) {
      Config.Extensions.extensions.removeProperty(key);
    }
    Config.Gallery.NavBar.links = [];
    ExtensionConfigTemplateLoader.Instance.loadExtensionTemplates(Config);
    Config.loadSync();
    Config.Extensions.enabled = true;
    // runs before the extensions load
    ConfigDiagnostics.testNavBarConfig(Config.Gallery.NavBar);
    await em.init();
  };

  const save = async (settingsPath: 'Gallery' | 'Extensions', change: (settings: any) => void): Promise<ErrorDTO | undefined> => {
    const settings = JSON.parse(JSON.stringify(ConfigClassBuilder.attachPrivateInterface(Config[settingsPath]).toJSON({skipTags: {secret: true}})));
    change(settings);
    const req: any = {
      session: {context: {user: {role: UserRoles.Admin}}}, sessionOptions: {}, query: {}, params: {}, body: {settingsPath, settings}
    };
    return new Promise((resolve) => {
      SettingsMWs.updateSettings(req, null!, resolve as any).catch(resolve);
    });
  };
  const saveLinks = async (change: (links: any[]) => any[]): Promise<void> => {
    expect(await save('Gallery', g => g.NavBar.links = change(g.NavBar.links))).to.be.undefined;
  };

  beforeEach(async () => {
    await sqlHelper.initDB();
    fs.mkdirSync(extFolder, {recursive: true});
    Config.Extensions.enabled = true;
    Config.Extensions.folder = extFolder;
    ProjectPath.reset();
    fs.writeFileSync(configPath, JSON.stringify({Extensions: {folder: extFolder}, Gallery: {NavBar: {links: DEFAULT_TABS.map(type => ({type}))}}}));
    em = ObjectManagers.getInstance().ExtensionManager;
  });

  afterEach(async () => {
    await em.cleanUp();
    await sqlHelper.clearDB();
    fs.rmSync(extFolder, {recursive: true, force: true});
    fs.rmSync(configPath, {force: true});
    for (const key of [...Config.Extensions.extensions.keys()]) {
      Config.Extensions.extensions.removeProperty(key);
    }
    TestHelper.resetConfig();
  });

  it('should add one tab for a new page with a navLink and save it, then not write the config again', async () => {
    writeExtension(ID, ['timeline']);
    await restart();
    expectTabs([...DEFAULT_TABS, ID + '/timeline']);
    expect(linkedPages(ID)).to.deep.equal(['timeline']);
    expect(readFile().Extensions.extensions[ID].linkedPages).to.deep.equal(['timeline']);
    // the tab shows the page's own name until the admin sets one
    expect(Config.Gallery.NavBar.links[3].name).to.be.undefined;

    // a write would change its format
    const file = JSON.stringify(readFile());
    fs.writeFileSync(configPath, file);
    await restart();
    await em.reloadExtension(ID);
    expect(fs.readFileSync(configPath, 'utf8')).to.equal(file);
    expect(tabs()).to.deep.equal([...DEFAULT_TABS, ID + '/timeline']);
  });

  const changes: Record<string, { change: (links: any[]) => any[], expected: string[], name?: string }> = {
    removed: {change: links => links.slice(0, 3), expected: DEFAULT_TABS},
    moved: {change: links => [links[3], ...links.slice(0, 3)], expected: [ID + '/timeline', ...DEFAULT_TABS]},
    renamed: {
      change: links => [...links.slice(0, 3), {...links[3], name: 'Idővonal'}], expected: [...DEFAULT_TABS, ID + '/timeline'], name: 'Idővonal'
    }
  };
  for (const [what, {change, expected, name}] of Object.entries(changes)) {
    it(`should leave a ${what} tab as it is after a restart, a reload, off and on, and an update`, async () => {
      writeExtension(ID, ['timeline']);
      await restart();
      await saveLinks(change);
      const check = (): void => {
        expectTabs(expected);
        expect(Config.Gallery.NavBar.links.find(l => l.extensionId === ID)?.name).to.equal(name);
      };
      check();
      await restart();
      check();
      await em.reloadExtension(ID);
      check();
      for (const enabled of [false, true]) {
        expect(await save('Extensions', e => e.extensions[ID].enabled = enabled)).to.be.undefined;
        expect(em.loaded.has(ID)).to.equal(enabled);
        check();
      }
      // an update with a second page adds only its tab
      await install(ID, ['timeline', 'map']);
      expectTabs([...expected, ID + '/map']);
    });
  }

  it('should not add a tab if init fails', async () => {
    writeExtension(ID, ['timeline'], true);
    await restart();
    expectTabs(DEFAULT_TABS);
    expect(linkedPages(ID)).to.deep.equal([]);
  });

  // a syntax error and a wrong value: typeconfig would go on with the defaults
  for (const broken of ['{"Gallery": {"NavBar": {}},}', '', JSON.stringify({Map: {enabled: 'not a boolean'}})]) {
    it(`should not touch a config file it can not read (${broken || 'empty'}), but load the page and its tab`, async () => {
      writeExtension(ID, ['timeline']);
      ExtensionConfigTemplateLoader.Instance.loadExtensionTemplates(Config);
      fs.writeFileSync(configPath, broken);
      await em.init();
      expect(fs.readFileSync(configPath, 'utf8')).to.equal(broken);
      expect(em.loaded.get(ID)!.object.ui.getPageDTOs(UserRoles.User).map(p => p.id)).to.deep.equal(['timeline', 'no-tab']);
      expect(tabs()).to.deep.equal([...DEFAULT_TABS, ID + '/timeline']);
    });
  }

  it('should load the page and its tab if the config file is read-only', async () => {
    writeExtension(ID, ['timeline']);
    fs.chmodSync(configPath, 0o444);
    try {
      await restart();
      expect(em.loaded.has(ID)).to.be.true;
      expect(tabs()).to.deep.equal([...DEFAULT_TABS, ID + '/timeline']);
    } finally {
      fs.chmodSync(configPath, 0o666);
    }
  });

  it('should remove the entry and only the own tabs of a deleted extension, and add them again on a new install', async () => {
    writeExtension(ID, ['timeline', 'map']);
    writeExtension('other', ['timeline']);
    await restart();
    await em.deleteExtension(ID);
    expectTabs([...DEFAULT_TABS, 'other/timeline']);
    expect(Object.keys(readFile().Extensions.extensions)).to.deep.equal(['other']);

    await install(ID, ['timeline']);
    expectTabs([...DEFAULT_TABS, 'other/timeline', ID + '/timeline']);
  });

  it('should not add a second tab if the folder was deleted by hand and the extension is installed again', async () => {
    writeExtension(ID, ['timeline']);
    await restart();
    await em.cleanUp();
    removeFolder(ID);
    await restart();
    // also drops the entry of the missing extension
    await saveLinks(links => links);
    expect(readFile().Extensions.extensions).to.deep.equal({});

    await install(ID, ['timeline']);
    expectTabs([...DEFAULT_TABS, ID + '/timeline']);
    expect(linkedPages(ID)).to.deep.equal(['timeline']);
  });

  for (const [why, breakIt] of Object.entries({
    off: async () => {
      expect(await save('Extensions', e => e.extensions[ID].enabled = false)).to.be.undefined;
    },
    failing: async () => writeExtension(ID, ['timeline'], true),
    'without its folder': async () => {
      await em.cleanUp();
      removeFolder(ID);
    }
  })) {
    it(`should keep the tab on a start and when settings are saved while the extension is ${why}`, async () => {
      writeExtension(ID, ['timeline']);
      await restart();
      await breakIt();
      await restart();
      expect(em.loaded.has(ID)).to.be.false;
      await ConfigDiagnostics.runDiagnostics();
      await saveLinks(links => links);
      expectTabs([...DEFAULT_TABS, ID + '/timeline']);
    });
  }

  it('should keep the linked pages when the settings page saves an Extensions section', async () => {
    writeExtension(ID, ['timeline']);
    await restart();
    await saveLinks(links => links.slice(0, 3));
    // the settings page doesn't get them; a forged empty list doesn't count either
    expect(await save('Extensions', e => {
      expect(e.extensions[ID]).to.not.have.property('linkedPages');
      e.extensions[ID].linkedPages = [];
    })).to.be.undefined;
    expect(readFile().Extensions.extensions[ID].linkedPages).to.deep.equal(['timeline']);
    await restart();
    expectTabs(DEFAULT_TABS);
  });
});
