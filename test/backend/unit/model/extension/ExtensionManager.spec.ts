import {expect} from 'chai';
import express from 'express';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as http from 'node:http';
import {AddressInfo} from 'node:net';
import {ServerExtensionsEntryConfig} from '../../../../../src/common/config/private/subconfigs/ServerExtensionsConfig';
import {ConfigClassBuilder} from 'typeconfig/node';
import {ExtensionConfigWrapper} from '../../../../../src/backend/model/extension/config/ExtensionConfigWrapper';
import {ExtensionManager} from '../../../../../src/backend/model/extension/ExtensionManager';
import {ExtensionEvent} from '../../../../../src/backend/model/extension/events/ExtensionEvent';
import {extensionEvents} from '../../../../../src/backend/model/extension/events/ExtensionEvents';
import {IExtensionObject} from '../../../../../src/backend/model/extension/IExtension';
import {TestHelper} from '../../../../TestHelper';
import {ProjectPath} from '../../../../../src/backend/ProjectPath';
import {Config} from '../../../../../src/common/config/private/Config';
import {ExtensionListItem} from '../../../../../src/common/entities/extension/ExtensionListItem';
import {ExtensionAppVersion} from '../../../../../src/backend/model/extension/install/ExtensionAppVersion';
import {Logger} from '../../../../../src/backend/Logger';
import {MessengerRepository} from '../../../../../src/backend/model/messenger/MessengerRepository';
import {UserRoles} from '../../../../../src/common/entities/UserDTO';
import {SessionContext} from '../../../../../src/backend/model/SessionContext';
import {ExtensionConfigTemplateLoader} from '../../../../../src/backend/model/extension/config/ExtensionConfigTemplateLoader';
import {PrivateConfigClass} from '../../../../../src/common/config/private/PrivateConfigClass';
import AdmZip from 'adm-zip';

// to help WebStorm to handle the test cases
declare let describe: any;
declare const before: any;
declare const after: any;
declare const beforeEach: any;
declare const afterEach: any;
declare const it: any;


describe('ExtensionManager', () => {
  before(TestHelper.resetConfig);

  describe('extension id', () => {
    const tmpDir = path.join(__dirname, 'tmp_ext_id');
    const extFolder = path.join(tmpDir, 'extensions');
    // a folder name with characters that are Express path syntax (and allowed in folder names on Windows too)
    const ODD_FOLDER = 'Árvíz #1 {x} (y)';
    let origExtFolder: string;
    let origError: typeof Logger.error;
    let errors: string[];
    let server: http.Server;
    let baseUrl: string;
    let em: ExtensionManager;

    // answers its id and name on /ping
    const writeExtension = (folder: string, name: string): void => {
      fs.mkdirSync(path.join(extFolder, folder, 'node_modules'), {recursive: true});
      fs.writeFileSync(path.join(extFolder, folder, 'package.json'), JSON.stringify({name}));
      fs.writeFileSync(path.join(extFolder, folder, 'server.js'), `
module.exports.init = async (ext) => {
  ext.RESTApi.get.rawMiddleware(['ping'], 0, (req, res) => res.send(ext.extensionId + ' ' + ext.extensionName));
};
`);
      Config.Extensions.extensions.addProperty(folder, {type: ServerExtensionsEntryConfig}, new ServerExtensionsEntryConfig(folder));
    };

    const ping = async (id: string): Promise<string> => {
      const res = await fetch(baseUrl + '/' + encodeURIComponent(id) + '/ping');
      return res.status + ' ' + await res.text();
    };

    beforeEach(async () => {
      origExtFolder = ProjectPath.ExtensionFolder;
      ProjectPath.ExtensionFolder = extFolder;
      Config.Extensions.enabled = true;
      errors = [];
      origError = Logger.error;
      Logger.error = (...args: unknown[]): void => {
        errors.push(args.map(a => a instanceof Error ? a.message : String(a)).join(' '));
      };
      em = new ExtensionManager();
      const app = express();
      app.use((req, res, next) => em.handleRequest(req, res, next));
      app.use((req, res) => res.status(404).send('not found'));
      server = app.listen(0);
      await new Promise<void>((resolve) => server.once('listening', () => resolve()));
      baseUrl = 'http://localhost:' + (server.address() as AddressInfo).port;
    });

    afterEach(async () => {
      await em.cleanUp();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      Logger.error = origError;
      ProjectPath.ExtensionFolder = origExtFolder;
      for (const key of [...Config.Extensions.extensions.keys()]) {
        Config.Extensions.extensions.removeProperty(key);
      }
      fs.rmSync(tmpDir, {recursive: true, force: true});
    });

    after(TestHelper.resetConfig);

    it('should use the folder name as the id, also for extensions with the same name', async () => {
      writeExtension('a', 'sample');
      writeExtension('b', 'sample');

      await (em as any).loadAll();

      expect([...em.loaded.keys()]).to.deep.equal(['a', 'b']);
      expect(await ping('a')).to.equal('200 a sample');
      expect(await ping('b')).to.equal('200 b sample');
    });

    it('should reach the routes of an extension whose folder name has any character', async () => {
      writeExtension(ODD_FOLDER, 'odd');

      await (em as any).loadAll();

      expect(await ping(ODD_FOLDER)).to.equal('200 ' + ODD_FOLDER + ' odd');
      expect(await ping('Árvíz #1')).to.equal('404 not found');
    });

    it('should load an extension with any folder name, also names that the app used for its own extension routes', async () => {
      writeExtension('list', 'list');
      writeExtension('ui-config', 'ui-config');

      await (em as any).loadAll();

      expect([...em.loaded.keys()]).to.deep.equal(['list', 'ui-config']);
      expect(await ping('list')).to.equal('200 list list');
      expect(await ping('ui-config')).to.equal('200 ui-config ui-config');
      expect(errors).to.deep.equal([]);
    });
  });

  describe('request-provided extension names', () => {
    const tmpDir = path.join(__dirname, 'tmp_ext');
    const extFolder = path.join(tmpDir, 'extensions');
    const victim = path.join(tmpDir, 'victim');
    let origExtFolder: string;

    beforeEach(() => {
      origExtFolder = ProjectPath.ExtensionFolder;
      fs.mkdirSync(extFolder, {recursive: true});
      fs.mkdirSync(victim, {recursive: true});
      ProjectPath.ExtensionFolder = extFolder;
      Config.Extensions.enabled = true;
    });

    afterEach(() => {
      ProjectPath.ExtensionFolder = origExtFolder;
      fs.rmSync(tmpDir, {recursive: true, force: true});
    });

    after(TestHelper.resetConfig);

    const expectError = async (fn: () => Promise<unknown>, msg: string): Promise<void> => {
      let err: Error = null!;
      try {
        await fn();
      } catch (e) {
        err = e as Error;
      }
      expect(err, msg).to.not.be.null;
      expect(err.message).to.contain(msg);
    };

    it('should not delete anything outside of the extension folder', async () => {
      const em = new ExtensionManager();
      for (const key of ['..', '../victim', path.join('..', 'victim'), '.', '']) {
        await expectError(() => em.deleteExtension(key), 'Invalid extension');
        expect(fs.existsSync(victim), key).to.be.true;
        expect(fs.existsSync(extFolder), key).to.be.true;
      }
    });

    it('should not save a config that it could not read fully when it deletes an extension', async () => {
      const em = new ExtensionManager();
      fs.mkdirSync(path.join(extFolder, 'to-delete'));
      const config = await ExtensionConfigWrapper.original();
      const configPath = (ConfigClassBuilder.attachPrivateInterface(config).__options as { configPath: string }).configPath;
      const file = fs.readFileSync(configPath, 'utf8');
      // everything after the broken value would be saved with its default
      const broken = JSON.stringify({Map: {enabled: 'not a boolean'}, Jobs: {maxSavedProgress: 77}});
      fs.writeFileSync(configPath, broken);
      try {
        await expectError(() => em.deleteExtension('to-delete'), 'Can\'t read the config file');
        expect(fs.readFileSync(configPath, 'utf8')).to.equal(broken);
      } finally {
        fs.writeFileSync(configPath, file);
      }
    });

    it('should not load anything outside of the extension folder on reload', async () => {
      const em = new ExtensionManager();
      fs.writeFileSync(path.join(victim, 'server.js'), 'module.exports.init = async () => { global.__extVictimLoaded = true; };');
      for (const key of ['..', '../victim', path.join('..', 'victim'), '.', '']) {
        await expectError(() => em.reloadExtension(key), 'Invalid extension');
      }
      expect((global as any).__extVictimLoaded).to.be.undefined;
      expect([...em.loaded.keys()]).to.deep.equal([]);
    });

    it('should not install an extension into a folder outside of the extension folder', async () => {
      const em = new ExtensionManager();
      for (const id of ['../victim', '..', 'a/b', 'a\\b']) {
        em.installer.repository.getExtensionList = async (): Promise<ExtensionListItem[]> =>
          [{id, name: id, zipUrl: 'http://localhost:1/ext.zip'} as ExtensionListItem];
        await expectError(() => em.installExtension(id), 'Invalid extension');
      }
      expect(fs.readdirSync(extFolder)).to.deep.equal([]);
      expect(fs.readdirSync(tmpDir).sort()).to.deep.equal(['extensions', 'victim']);
    });
  });

  describe('reload', () => {
    const tmpDir = path.join(__dirname, 'tmp_ext_reload');
    const extFolder = path.join(tmpDir, 'extensions');
    const folder = 'reload-test';
    let origExtFolder: string;
    let server: http.Server;
    let baseUrl: string;
    let em: ExtensionManager;
    const log = (): string[] => (global as any).__extReloadLog;

    // the extension answers with its version on a route and logs its init and cleanUp calls
    const writeExtension = (version: string): void => {
      fs.writeFileSync(path.join(extFolder, folder, 'server.js'), `
const version = '${version}';
module.exports.init = async (ext) => {
  global.__extReloadLog.push('init ' + version);
  ext.RESTApi.get.rawMiddleware(['ping'], 0, (req, res) => res.send(version));
  ext.events.gallery.DiskManager.excludeDir.before(async (input) => {
    global.__extReloadLog.push('event ' + version);
    return input;
  });
};
module.exports.cleanUp = async () => {
  global.__extReloadLog.push('cleanUp ' + version);
};
`);
    };

    const ping = async (): Promise<string> => {
      const res = await fetch(baseUrl + '/' + folder + '/ping');
      return res.status + ' ' + await res.text();
    };

    beforeEach(async () => {
      origExtFolder = ProjectPath.ExtensionFolder;
      fs.mkdirSync(path.join(extFolder, folder), {recursive: true});
      ProjectPath.ExtensionFolder = extFolder;
      Config.Extensions.enabled = true;
      Config.Extensions.extensions.addProperty(folder, {type: ServerExtensionsEntryConfig}, new ServerExtensionsEntryConfig(folder));
      (global as any).__extReloadLog = [];
      writeExtension('v1');

      em = new ExtensionManager();
      const app = express();
      app.use((req, res, next) => em.handleRequest(req, res, next));
      app.use((req, res) => res.status(404).send('not found'));
      server = app.listen(0);
      await new Promise<void>((resolve) => server.once('listening', () => resolve()));
      baseUrl = 'http://localhost:' + (server.address() as AddressInfo).port;
      await (em as any).loadAll();
    });

    afterEach(async () => {
      // the events live as long as the app: a manager left running would keep its handlers for the next tests
      await em.cleanUp();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      ProjectPath.ExtensionFolder = origExtFolder;
      fs.rmSync(tmpDir, {recursive: true, force: true});
      delete (global as any).__extReloadLog;
    });

    after(TestHelper.resetConfig);

    it('should run the changed code of the extension', async () => {
      expect(await ping()).to.equal('200 v1');
      writeExtension('v2');

      await em.reloadExtension(folder);

      expect(log()).to.deep.equal(['init v1', 'cleanUp v1', 'init v2']);
      expect(await ping()).to.equal('200 v2');
    });

    it('should remove the routes of the extension on clean up', async () => {
      expect(await ping()).to.equal('200 v1');
      await em.cleanUp();
      expect(await ping()).to.equal('404 not found');
    });

    it('should remove the event handlers of the extension on reload', async () => {
      writeExtension('v2');
      await em.reloadExtension(folder);
      (global as any).__extReloadLog = [];

      await (extensionEvents.gallery.DiskManager.excludeDir as ExtensionEvent<[{name: string, parentDirRelativeName: string, parentDirAbsoluteName: string}], boolean>)
        .triggerBefore([{name: 'a', parentDirRelativeName: '', parentDirAbsoluteName: ''}], {stopPropagation: false});

      expect(log()).to.deep.equal(['event v2']);
    });

    it('should init an extension that had no extension object yet', async () => {
      await em.cleanUp();
      writeExtension('v2');

      await em.reloadExtension(folder);

      expect(await ping()).to.equal('200 v2');
    });
  });

  /**
   * ↻ loads whatever changed in the folder of the extension: a folder copied in while the app runs, a changed config.js.
   * The settings live in the running config and in config.json (test/tmp/config.json in the tests).
   */
  describe('reload of the files on disk', () => {
    const tmpDir = path.join(__dirname, 'tmp_ext_reload_files');
    const extFolder = path.join(tmpDir, 'extensions');
    let origExtFolder: string;
    let origWarn: typeof console.warn;
    let origError: typeof Logger.error;
    let warnings: string[];
    let configPath: string;
    let em: ExtensionManager;
    // the settings each extension saw in its last init, by folder
    const seen = (): Record<string, unknown> => (global as any).__extReloadFilesSeen;

    const writeServer = (folder: string, code = ''): void => {
      fs.mkdirSync(path.join(extFolder, folder), {recursive: true});
      fs.writeFileSync(path.join(extFolder, folder, 'server.js'), `
module.exports.init = async (ext) => {
  global.__extReloadFilesSeen[ext.extensionId] = JSON.parse(JSON.stringify(ext.config.getConfig() ?? null));
  ${code}
};
`);
    };

    // a compiled typeconfig class, like the one of a TypeScript config.ts; settings: name -> [type, default]
    const writeConfigJs = (folder: string, settings: Record<string, [string, unknown]>, base = extFolder): void => {
      fs.writeFileSync(path.join(base, folder, 'config.js'), `
const {SubConfigClass, ConfigProperty} = require('typeconfig/common');
class Settings {
  constructor() {
    ${Object.entries(settings).map(([k, [, d]]) => `this.${k} = ${JSON.stringify(d)};`).join('\n    ')}
  }
}
for (const [key, type] of ${JSON.stringify(Object.entries(settings).map(([k, [t]]) => [k, t]))}) {
  const d = ConfigProperty({type})(Settings.prototype, key, undefined);
  if (d) {
    Object.defineProperty(Settings.prototype, key, d);
  }
}
const Template = SubConfigClass({softReadonly: true})(Settings);
module.exports.initConfig = (e) => e.setConfigTemplate(Template);
`);
    };

    const entry = (config: { Extensions: { extensions: unknown } }, folder: string): ServerExtensionsEntryConfig =>
      (config.Extensions.extensions as Record<string, ServerExtensionsEntryConfig>)[folder];
    const settings = (config: { Extensions: { extensions: unknown } }, folder: string): Record<string, unknown> =>
      entry(config, folder).configs as unknown as Record<string, unknown>;

    // the app starts: the extensions of the folder get their entries, with the values of config.json
    const startApp = async (): Promise<void> => {
      ExtensionConfigTemplateLoader.Instance.loadExtensionTemplates(Config);
      const saved = await ExtensionConfigWrapper.original(false, true);
      for (const key of Config.Extensions.extensions.keys()) {
        (Config.Extensions.extensions as unknown as Record<string, unknown>)[key] =
          (entry(saved, key) as unknown as { toJSON: (o: object) => unknown }).toJSON({});
      }
      await (em as any).loadAll();
    };

    // what an admin saved on the settings page: in the running config and in config.json
    const saveSettings = async (change: (config: PrivateConfigClass) => void): Promise<void> => {
      const saved = await ExtensionConfigWrapper.original(false, true);
      change(saved);
      await saved.save();
      change(Config);
    };

    const expectError = async (fn: () => Promise<unknown>, msg: string): Promise<void> => {
      let err: Error = null!;
      try {
        await fn();
      } catch (e) {
        err = e as Error;
      }
      expect(err, msg).to.not.be.null;
      expect(err.message).to.contain(msg);
    };

    const resetTemplateLoader = (): void => {
      (ExtensionConfigTemplateLoader.Instance as any).extensionList = [];
      (ExtensionConfigTemplateLoader.Instance as any).extensionTemplates = [];
    };

    beforeEach(async () => {
      origExtFolder = ProjectPath.ExtensionFolder;
      fs.mkdirSync(extFolder, {recursive: true});
      ProjectPath.ExtensionFolder = extFolder;
      Config.Extensions.enabled = true;
      for (const key of [...Config.Extensions.extensions.keys()]) {
        Config.Extensions.extensions.removeProperty(key);
      }
      resetTemplateLoader();
      configPath = (ConfigClassBuilder.attachPrivateInterface(await ExtensionConfigWrapper.original()).__options as { configPath: string }).configPath;
      fs.rmSync(configPath, {force: true});
      (global as any).__extReloadFilesSeen = {};
      warnings = [];
      origWarn = console.warn;
      origError = Logger.error;
      console.warn = (...args: unknown[]): void => {
        warnings.push(args.map(a => a instanceof Error ? a.message : String(a)).join(' '));
      };
      Logger.error = (): void => {
        // expected errors of the failing reloads
      };
      em = new ExtensionManager();
    });

    afterEach(async () => {
      // the events live as long as the app: a manager left running would keep its handlers for the next tests
      await em.cleanUp();
      console.warn = origWarn;
      Logger.error = origError;
      ProjectPath.ExtensionFolder = origExtFolder;
      for (const key of [...Config.Extensions.extensions.keys()]) {
        Config.Extensions.extensions.removeProperty(key);
      }
      resetTemplateLoader();
      // the next test writes other files to the same paths
      ExtensionConfigTemplateLoader.clearRequireCache(extFolder);
      fs.rmSync(configPath, {force: true});
      fs.rmSync(tmpDir, {recursive: true, force: true});
      delete (global as any).__extReloadFilesSeen;
    });

    after(TestHelper.resetConfig);

    it('should load an extension that was copied into the extensions folder after the app started', async () => {
      await startApp();
      writeServer('copied');
      writeConfigJs('copied', {greeting: ['string', 'hello']});

      await em.reloadExtension('copied');

      expect([...em.loaded.keys()]).to.deep.equal(['copied']);
      expect(seen()['copied']).to.deep.equal({greeting: 'hello'});
      expect(settings(await ExtensionConfigWrapper.original(false, true), 'copied')['greeting']).to.equal('hello');
    });

    it('should use the changed config.js: keep the saved values, add the new settings and drop the removed ones', async () => {
      writeServer('ext');
      writeConfigJs('ext', {kept: ['string', 'x'], removed: ['string', 'r']});
      await startApp();
      await saveSettings(c => {
        Object.assign(settings(c, 'ext'), {kept: 'admin', removed: 'gone'});
      });

      writeConfigJs('ext', {kept: ['string', 'x'], added: ['string', 'new']});
      await em.reloadExtension('ext');

      const expected = {kept: 'admin', added: 'new'};
      expect(seen()['ext']).to.deep.equal(expected);
      expect(JSON.parse(JSON.stringify(settings(await ExtensionConfigWrapper.original(false, true), 'ext')))).to.deep.equal(expected);
      expect(fs.readFileSync(configPath, 'utf8')).to.not.contain('"removed"');
      expect(warnings).to.deep.equal([]);
    });

    it('should reset the settings of the extension with a log if a saved value does not fit the changed config.js', async () => {
      writeServer('ext');
      writeConfigJs('ext', {kept: ['string', 'x'], retyped: ['unsignedInt', 1]});
      await startApp();
      await saveSettings(c => {
        Object.assign(settings(c, 'ext'), {kept: 'admin', retyped: 5});
        entry(c, 'ext').ignoreAppVersion = true;
        entry(c, 'ext').linkedPages = ['page'];
        c.Messaging.Email.emailFrom = 'kept@example.com';
      });

      writeConfigJs('ext', {kept: ['string', 'x'], retyped: ['boolean', true]});
      await em.reloadExtension('ext');

      const expected = {kept: 'x', retyped: true};
      expect(seen()['ext']).to.deep.equal(expected);
      expect(entry(Config, 'ext').ignoreAppVersion).to.be.true;
      expect(entry(Config, 'ext').linkedPages).to.deep.equal(['page']);
      expect(warnings.length).to.equal(1);
      expect(warnings[0]).to.contain('"ext"');
      // saved, with the rest of the app's settings
      const saved = await ExtensionConfigWrapper.original(false, true);
      expect(JSON.parse(JSON.stringify(settings(saved, 'ext')))).to.deep.equal(expected);
      expect(entry(saved, 'ext').ignoreAppVersion).to.be.true;
      expect(entry(saved, 'ext').linkedPages).to.deep.equal(['page']);
      expect(saved.Messaging.Email.emailFrom).to.equal('kept@example.com');
      expect(warnings.length).to.equal(1);
    });

    it('should keep the settings and the running extension if the changed config.js throws', async () => {
      writeServer('ext');
      writeConfigJs('ext', {kept: ['string', 'x']});
      await startApp();
      await saveSettings(c => {
        settings(c, 'ext')['kept'] = 'admin';
      });
      const file = fs.readFileSync(configPath, 'utf8');

      fs.writeFileSync(path.join(extFolder, 'ext', 'config.js'), 'throw new Error("broken config.js");');
      await expectError(() => em.reloadExtension('ext'), 'broken config.js');

      expect([...em.loaded.keys()]).to.deep.equal(['ext']);
      expect(settings(Config, 'ext')['kept']).to.equal('admin');
      expect(fs.readFileSync(configPath, 'utf8')).to.equal(file);
    });

    it('should reload changed code without saving, also if config.json can\'t be read', async () => {
      writeServer('ext');
      writeConfigJs('ext', {kept: ['string', 'x']});
      await startApp();
      const broken = JSON.stringify({Map: {enabled: 'not a boolean'}, Jobs: {maxSavedProgress: 77}});
      fs.writeFileSync(configPath, broken);

      writeServer('ext', 'global.__extReloadFilesSeen.v2 = true;');
      await em.reloadExtension('ext');

      expect(seen()['v2']).to.be.true;
      expect(fs.readFileSync(configPath, 'utf8')).to.equal(broken);
    });

    it('should not reload an extension whose settings changed if config.json can\'t be read', async () => {
      writeServer('ext');
      writeConfigJs('ext', {kept: ['string', 'x']});
      await startApp();
      const broken = JSON.stringify({Map: {enabled: 'not a boolean'}, Jobs: {maxSavedProgress: 77}});
      fs.writeFileSync(configPath, broken);

      writeConfigJs('ext', {kept: ['string', 'x'], added: ['string', 'new']});
      await expectError(() => em.reloadExtension('ext'), 'Can\'t read the config file');

      expect(fs.readFileSync(configPath, 'utf8')).to.equal(broken);
      expect([...em.loaded.keys()]).to.deep.equal(['ext']);
      expect(JSON.parse(JSON.stringify(settings(Config, 'ext')))).to.deep.equal({kept: 'x'});
    });

    it('should keep the settings that were just saved when the extension is switched off and on', async () => {
      writeServer('ext');
      writeConfigJs('ext', {kept: ['string', 'x']});
      await startApp();

      let before = ExtensionManager.getLoadSettings();
      await saveSettings(c => {
        entry(c, 'ext').enabled = false;
        settings(c, 'ext')['kept'] = 'admin';
      });
      await em.applyLoadSettings(before);
      expect([...em.loaded.keys()]).to.deep.equal([]);

      before = ExtensionManager.getLoadSettings();
      await saveSettings(c => {
        entry(c, 'ext').enabled = true;
      });
      await em.applyLoadSettings(before);

      expect([...em.loaded.keys()]).to.deep.equal(['ext']);
      expect(seen()['ext']).to.deep.equal({kept: 'admin'});
      expect(settings(await ExtensionConfigWrapper.original(false, true), 'ext')['kept']).to.equal('admin');
    });

    it('should leave the other extensions running when a reload fails', async () => {
      writeServer('a');
      writeServer('b');
      writeConfigJs('b', {kept: ['string', 'x']});
      await startApp();

      fs.writeFileSync(path.join(extFolder, 'b', 'config.js'), 'throw new Error("broken config.js");');
      await expectError(() => em.reloadExtension('b'), 'broken config.js');
      expect([...em.loaded.keys()].sort()).to.deep.equal(['a', 'b']);

      writeConfigJs('b', {kept: ['string', 'x']});
      writeServer('b', 'throw new Error("broken init");');
      await expectError(() => em.reloadExtension('b'), 'broken init');
      expect([...em.loaded.keys()]).to.deep.equal(['a']);
    });

    it('should keep the settings when an extension is installed over its installed copy', async () => {
      writeServer('ext');
      writeConfigJs('ext', {kept: ['string', 'x']});
      await startApp();
      await saveSettings(c => {
        settings(c, 'ext')['kept'] = 'admin';
      });

      // the new version, as the repository would send it
      const update = path.join(tmpDir, 'update');
      fs.cpSync(path.join(extFolder, 'ext'), path.join(update, 'ext'), {recursive: true});
      writeConfigJs('ext', {kept: ['string', 'x'], added: ['string', 'new']}, update);
      const zipPath = path.join(extFolder, 'ext.zip');
      const zip = new AdmZip();
      zip.addLocalFolder(path.join(update, 'ext'));
      zip.writeZip(zipPath);
      em.installer.download = async () => ({id: 'ext', zipPath});

      await em.installExtension('ext');

      expect(seen()['ext']).to.deep.equal({kept: 'admin', added: 'new'});
    });
  });

  describe('app version range', () => {
    const tmpDir = path.join(__dirname, 'tmp_ext_app_version');
    const extFolder = path.join(tmpDir, 'extensions');
    const folder = 'version-test';
    const extPath = path.join(extFolder, folder);
    let origExtFolder: string;
    let origWarn: typeof Logger.warn;
    let origInfo: typeof Logger.info;
    let warnings: string[];
    let infos: string[];
    let em: ExtensionManager;
    const inits = (): string[] => (global as any).__extVersionLog;

    // node_modules exists, so a load never runs npm install
    const writeExtension = (range: string | null, opts: { packageJson?: boolean, nodeModules?: boolean } = {}): void => {
      fs.rmSync(extPath, {recursive: true, force: true});
      fs.mkdirSync(extPath, {recursive: true});
      fs.writeFileSync(path.join(extPath, 'server.js'), 'module.exports.init = async () => { global.__extVersionLog.push("init"); };');
      if (opts.packageJson !== false) {
        fs.writeFileSync(path.join(extPath, 'package.json'),
          JSON.stringify({name: folder, ...(range === null ? {} : {engines: {pigallery2: range}})}));
      }
      if (opts.nodeModules !== false) {
        fs.mkdirSync(path.join(extPath, 'node_modules'));
      }
    };

    const conf = (): ServerExtensionsEntryConfig => Config.Extensions.extensions[folder] as ServerExtensionsEntryConfig;

    beforeEach(() => {
      origExtFolder = ProjectPath.ExtensionFolder;
      ProjectPath.ExtensionFolder = extFolder;
      Config.Extensions.enabled = true;
      Config.Environment.appVersion = '4.1.0';
      Config.Extensions.extensions.addProperty(folder, {type: ServerExtensionsEntryConfig}, new ServerExtensionsEntryConfig(folder));
      (global as any).__extVersionLog = [];
      warnings = [];
      infos = [];
      origWarn = Logger.warn;
      origInfo = Logger.info;
      Logger.warn = (...args: unknown[]): void => {
        warnings.push(args.join(' '));
      };
      Logger.info = (...args: unknown[]): void => {
        infos.push(args.join(' '));
      };
      em = new ExtensionManager();
    });

    afterEach(async () => {
      // the events live as long as the app: a manager left running would keep its handlers for the next tests
      await em.cleanUp();
      Logger.warn = origWarn;
      Logger.info = origInfo;
      ProjectPath.ExtensionFolder = origExtFolder;
      Config.Extensions.extensions.removeProperty(folder);
      fs.rmSync(tmpDir, {recursive: true, force: true});
      delete (global as any).__extVersionLog;
    });

    after(TestHelper.resetConfig);

    it('should load an extension without a package.json, with an info log', async () => {
      writeExtension(null, {packageJson: false});
      await (em as any).load(folder);
      expect(inits()).to.deep.equal(['init']);
      expect(infos.join('\n')).to.contain(`"${folder}" doesn't declare the app versions`);
      expect(warnings).to.deep.equal([]);
    });

    it('should load an extension without a range, with an info log', async () => {
      writeExtension(null);
      await (em as any).load(folder);
      expect(inits()).to.deep.equal(['init']);
      expect(infos.join('\n')).to.contain(`"${folder}" doesn't declare the app versions`);
      expect(warnings).to.deep.equal([]);
    });

    it('should load an extension whose range matches, without a warning', async () => {
      writeExtension('>=4.0.0-0 <5');
      await (em as any).load(folder);
      expect(inits()).to.deep.equal(['init']);
      expect(warnings).to.deep.equal([]);
    });

    it('should not load an extension whose range does not match, and not run npm install for it', async () => {
      writeExtension('>=3.0.0-0 <4', {nodeModules: false});
      await (em as any).load(folder);
      expect(inits()).to.deep.equal([]);
      expect([...em.loaded.keys()]).to.deep.equal([]);
      expect(fs.existsSync(path.join(extPath, 'node_modules'))).to.be.false;
      expect(fs.existsSync(path.join(extPath, 'package-lock.json'))).to.be.false;
      expect(warnings.join('\n')).to.contain(`Not loading extension "${folder}": it supports app versions ">=3.0.0-0 <4", this is 4.1.0`);
      // never saved as switched off: an update of the app or the extension checks it again
      expect(conf().enabled).to.be.true;
    });

    it('should not load an extension with an invalid range', async () => {
      writeExtension('version four');
      await (em as any).load(folder);
      expect(inits()).to.deep.equal([]);
      expect(warnings.join('\n')).to.contain('"version four" is not a valid semver range');
    });

    it('should match prerelease builds of the app', () => {
      const cases: [string, string, boolean][] = [
        ['3.9.1-edge', '>=3.9.0-0 <4', true],
        ['4.0.0-edge', '>=4.0.0-0 <5', true],
        ['4.0.0-rc', '>=4.0.0-0 <5', true],
        ['4.1.0-edge', '>=4.0.0-0 <5', true],
        ['4.0.0', '>=4.0.0-0 <5', true],
        ['3.9.1-edge', '>=4.0.0-0 <5', false],
        ['5.0.0-edge', '>=4.0.0-0 <5', false],
      ];
      for (const [appVersion, range, matches] of cases) {
        writeExtension(range);
        expect(ExtensionAppVersion.check(extPath, appVersion).matches, appVersion + ' in ' + range).to.equal(matches);
      }
    });

    it('should load a prerelease build of the app', async () => {
      Config.Environment.appVersion = '4.1.0-edge';
      writeExtension('>=4.0.0-0 <5');
      await (em as any).load(folder);
      expect(inits()).to.deep.equal(['init']);
    });

    it('should load an extension whose range does not match if the admin turned it on anyway, with a warning', async () => {
      writeExtension('>=3.0.0-0 <4');
      conf().ignoreAppVersion = true;
      await (em as any).load(folder);
      expect(inits()).to.deep.equal(['init']);
      expect(warnings.join('\n')).to.contain(`Loading extension "${folder}" although it supports app versions ">=3.0.0-0 <4", this is 4.1.0`);
    });

    it('should load an extension as soon as its load anyway setting is turned on, and unload it when it is switched off', async () => {
      writeExtension('>=3.0.0-0 <4');
      await (em as any).loadAll();
      expect([...em.loaded.keys()]).to.deep.equal([]);

      let before = ExtensionManager.getLoadSettings();
      conf().ignoreAppVersion = true;
      await em.applyLoadSettings(before);
      expect(inits()).to.deep.equal(['init']);
      expect([...em.loaded.keys()]).to.deep.equal([folder]);

      before = ExtensionManager.getLoadSettings();
      conf().enabled = false;
      await em.applyLoadSettings(before);
      expect([...em.loaded.keys()]).to.deep.equal([]);
    });

    it('should not reload an extension whose load settings did not change', async () => {
      writeExtension('>=4.0.0-0 <5');
      await (em as any).loadAll();
      expect(inits()).to.deep.equal(['init']);

      await em.applyLoadSettings(ExtensionManager.getLoadSettings());

      expect(inits()).to.deep.equal(['init']);
    });

    it('should check the range again on reload', async () => {
      writeExtension('>=3.0.0-0 <4');
      await (em as any).load(folder);
      expect(inits()).to.deep.equal([]);

      writeExtension('>=4.0.0-0 <5');
      await em.reloadExtension(folder);

      expect(inits()).to.deep.equal(['init']);
    });
  });

  /**
   * The app undoes everything an extension registered through its extension object,
   * also when the extension's own init or cleanUp throws.
   */
  describe('clean up', () => {
    const tmpDir = path.join(__dirname, 'tmp_ext_clean_up');
    const extFolder = path.join(tmpDir, 'extensions');
    const folder = 'clean-up-test';
    const other = 'clean-up-other';
    const MESSENGER = 'clean-up-test-messenger';
    let origExtFolder: string;
    let origError: typeof Logger.error;
    let errors: string[];
    let em: ExtensionManager;
    // what the extension does, set by each test before the extension loads
    const opts = (): CleanUpOptions => (global as any).__extCleanUp;
    interface CleanUpOptions {
      log: string[], failInit?: boolean, failCleanUp?: boolean, messengerName?: string, messengerTwice?: boolean,
      ext?: IExtensionObject<unknown>
    }

    // registers one of everything: a route, an event handler, a messenger and a UI action
    const writeExtension = (name: string): void => {
      fs.mkdirSync(path.join(extFolder, name, 'node_modules'), {recursive: true});
      fs.writeFileSync(path.join(extFolder, name, 'package.json'), JSON.stringify({name}));
      fs.writeFileSync(path.join(extFolder, name, 'server.js'), `
const name = '${name}';
module.exports.init = async (ext) => {
  const opts = global.__extCleanUp;
  opts.log.push('init ' + name);
  if (name !== '${folder}') {
    return;
  }
  opts.ext = ext;
  ext.RESTApi.get.rawMiddleware(['ping'], 0, (req, res) => res.send('pong'));
  ext.events.gallery.DiskManager.excludeDir.before(async (input) => input);
  ext.messengers.addMessenger(opts.messengerName || '${MESSENGER}', [], {sendMedia: async () => {}});
  if (opts.messengerTwice) {
    ext.messengers.addMessenger('${MESSENGER}', [], {sendMedia: async () => {}});
  }
  ext.ui.addAction({id: 'act', label: 'Act', svgIcon: {items: '<path/>'}, target: 'media', placements: {mediaTile: {}},
    action: {handler: () => {}}});
  if (opts.failInit) {
    throw new Error('init failed');
  }
};
module.exports.cleanUp = async () => {
  const opts = global.__extCleanUp;
  opts.log.push('cleanUp ' + name);
  if (opts.failCleanUp) {
    throw new Error('cleanUp failed');
  }
};
`);
      Config.Extensions.extensions.addProperty(name, {type: ServerExtensionsEntryConfig}, new ServerExtensionsEntryConfig(name));
    };

    const excludeDir = (): ExtensionEvent<unknown[], unknown> =>
      extensionEvents.gallery.DiskManager.excludeDir as unknown as ExtensionEvent<unknown[], unknown>;
    const handlerCount = (event: ExtensionEvent<unknown[], unknown>): number => (event as any).beforeHandlers.length;
    const actions = (): unknown[] => em.getUIExtensionConfigs({user: {role: UserRoles.Admin}} as SessionContext);
    const conf = (): ServerExtensionsEntryConfig => Config.Extensions.extensions[folder] as ServerExtensionsEntryConfig;

    const expectNothingLeft = (event: ExtensionEvent<unknown[], unknown>): void => {
      expect([...em.loaded.keys()], 'extension objects').to.not.include(folder);
      expect(handlerCount(event), 'event handlers').to.equal(0);
      expect(MessengerRepository.Instance.get(MESSENGER), 'messenger').to.be.undefined;
      expect(actions(), 'UI actions').to.deep.equal([]);
    };

    beforeEach(() => {
      origExtFolder = ProjectPath.ExtensionFolder;
      ProjectPath.ExtensionFolder = extFolder;
      Config.Extensions.enabled = true;
      Config.Environment.appVersion = '4.1.0';
      (global as any).__extCleanUp = {log: []} as CleanUpOptions;
      errors = [];
      origError = Logger.error;
      Logger.error = (...args: unknown[]): void => {
        errors.push(args.map(a => a instanceof Error ? a.message : String(a)).join(' '));
      };
      writeExtension(folder);
      em = new ExtensionManager();
    });

    afterEach(async () => {
      // the events live as long as the app: a manager left running would keep its handlers for the next tests
      await em.cleanUp();
      Logger.error = origError;
      ProjectPath.ExtensionFolder = origExtFolder;
      for (const name of [folder, other]) {
        if (Config.Extensions.extensions[name]) {
          Config.Extensions.extensions.removeProperty(name);
        }
      }
      // a failing test must not leave its messenger to the next one
      if (MessengerRepository.Instance.get(MESSENGER)) {
        MessengerRepository.Instance.remove({Name: MESSENGER});
      }
      fs.rmSync(tmpDir, {recursive: true, force: true});
      delete (global as any).__extCleanUp;
    });

    after(TestHelper.resetConfig);

    it('should register one of everything', async () => {
      await (em as any).loadAll();
      expect(handlerCount(excludeDir())).to.equal(1);
      expect(MessengerRepository.Instance.get(MESSENGER)).to.not.be.undefined;
      expect(actions()).to.have.length(1);
    });

    it('should leave nothing registered after the extension is switched off', async () => {
      await (em as any).loadAll();
      const before = ExtensionManager.getLoadSettings();
      conf().enabled = false;

      await em.applyLoadSettings(before);

      expectNothingLeft(excludeDir());
      expect(opts().log).to.deep.equal(['init ' + folder, 'cleanUp ' + folder]);
    });

    it('should leave one of everything registered after a reload', async () => {
      await (em as any).loadAll();
      await em.reloadExtension(folder);
      expect(handlerCount(excludeDir())).to.equal(1);
      expect(MessengerRepository.Instance.get(MESSENGER)).to.not.be.undefined;
      expect(actions()).to.have.length(1);
    });

    it('should leave nothing registered after the manager is cleaned up, also with the extensions switched off', async () => {
      await (em as any).loadAll();
      const event = excludeDir();
      Config.Extensions.enabled = false;

      await em.cleanUp();

      expectNothingLeft(event);
    });

    it('should remove everything and log the error when the cleanUp of the extension throws', async () => {
      await (em as any).loadAll();
      opts().failCleanUp = true;
      const before = ExtensionManager.getLoadSettings();
      conf().enabled = false;

      await em.applyLoadSettings(before);

      expectNothingLeft(excludeDir());
      expect(errors.join('\n')).to.contain('cleanUp failed');
    });

    it('should still load the new code on reload when the cleanUp of the extension throws', async () => {
      await (em as any).loadAll();
      opts().failCleanUp = true;

      await em.reloadExtension(folder);

      expect(opts().log).to.deep.equal(['init ' + folder, 'cleanUp ' + folder, 'init ' + folder]);
      expect(handlerCount(excludeDir())).to.equal(1);
    });

    it('should undo what a failing init registered, log it and still load the other extensions on start', async () => {
      writeExtension(other);
      opts().failInit = true;

      await (em as any).loadAll();

      expectNothingLeft(excludeDir());
      // the extension gets its cleanUp, to undo what it started itself
      expect(opts().log).to.deep.equal(['init ' + folder, 'cleanUp ' + folder, 'init ' + other]);
      expect([...em.loaded.keys()]).to.deep.equal([other]);
      expect(errors.join('\n')).to.contain('init failed');
    });

    it('should report a failing init on reload to the admin, with nothing left registered', async () => {
      await (em as any).loadAll();
      opts().failInit = true;

      let err: Error | null = null;
      try {
        await em.reloadExtension(folder);
      } catch (e) {
        err = e as Error;
      }

      expect(err?.message).to.contain('init failed');
      expectNothingLeft(excludeDir());
    });

    it('should ignore what the extension registers after it was cleaned up, with a log', async () => {
      await (em as any).loadAll();
      const ext = opts().ext!;
      const event = excludeDir();
      await em.reloadExtension(folder);
      const newExt = opts().ext!;
      expect(newExt).to.not.equal(ext);

      // e.g. from a timer that the extension forgot to stop
      ext.events.gallery.DiskManager.excludeDir.before(async (input) => input);
      ext.messengers.addMessenger('clean-up-test-late', [], {sendMedia: async () => undefined});

      expect(handlerCount(event)).to.equal(1);
      expect(MessengerRepository.Instance.get('clean-up-test-late')).to.be.undefined;
      expect(errors.join('\n')).to.contain('was cleaned up');
    });

    it('should clean up a messenger that the extension added twice', async () => {
      opts().messengerTwice = true;
      await (em as any).loadAll();
      expect(MessengerRepository.Instance.getAll().filter(m => m.Name === MESSENGER)).to.have.length(1);

      await em.cleanUp();

      expect(MessengerRepository.Instance.get(MESSENGER)).to.be.undefined;
      expect(errors).to.deep.equal([]);
    });

    it('should not replace a messenger that it did not add, but log and skip its own', async () => {
      const email = MessengerRepository.Instance.get('Email');
      expect(email).to.not.be.undefined;
      opts().messengerName = 'Email';
      await (em as any).loadAll();

      expect(MessengerRepository.Instance.get('Email')).to.equal(email);
      expect(errors.join('\n')).to.contain('Skipping messenger Email');

      await em.cleanUp();
      expect(MessengerRepository.Instance.get('Email')).to.equal(email);
    });

    it('should tell the extension the version of the app', async () => {
      await (em as any).loadAll();
      expect(opts().ext!.apiVersion).to.equal('4.1.0');
    });
  });
});
