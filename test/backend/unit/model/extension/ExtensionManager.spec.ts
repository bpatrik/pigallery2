import {expect} from 'chai';
import express from 'express';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as http from 'node:http';
import {AddressInfo} from 'node:net';
import {ServerExtensionsEntryConfig} from '../../../../../src/common/config/private/subconfigs/ServerExtensionsConfig';
import {ExtensionManager} from '../../../../../src/backend/model/extension/ExtensionManager';
import {ExtensionEvent} from '../../../../../src/backend/model/extension/ExtensionEvent';
import {IExtensionObject} from '../../../../../src/backend/model/extension/IExtension';
import {TestHelper} from '../../../../TestHelper';
import {ProjectPath} from '../../../../../src/backend/ProjectPath';
import {Config} from '../../../../../src/common/config/private/Config';
import {ExtensionListItem} from '../../../../../src/common/entities/extension/ExtensionListItem';
import {ExtensionAppVersion} from '../../../../../src/backend/model/extension/ExtensionAppVersion';
import {Logger} from '../../../../../src/backend/Logger';

// to help WebStorm to handle the test cases
declare let describe: any;
declare const before: any;
declare const after: any;
declare const beforeEach: any;
declare const afterEach: any;
declare const it: any;


describe('ExtensionManager', () => {
  before(TestHelper.resetConfig);

  it('should give every extension with the same name its own object', () => {
    const em = new ExtensionManager();
    const create = (folder: string): IExtensionObject<unknown> => (em as any).createUniqueExtensionObject('sample', folder);

    const ids = ['a', 'b', 'c', 'd'].map((folder) => create(folder).extensionId);

    expect(ids).to.deep.equal(['sample', 'sample_2', 'sample_3', 'sample_4']);
    expect(Object.values(em.extObjects).map((o) => o.folder)).to.deep.equal(['a', 'b', 'c', 'd']);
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

    it('should not install an extension into a folder outside of the extension folder', async () => {
      const em = new ExtensionManager();
      for (const id of ['../victim', '..', 'a/b', 'a\\b']) {
        em.repository.getExtensionList = async (): Promise<ExtensionListItem[]> =>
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
      await (em as any).initExtensions();
    });

    afterEach(async () => {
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

      await (em.events.gallery.DiskManager.excludeDir as ExtensionEvent<[{name: string, parentDirRelativeName: string, parentDirAbsoluteName: string}], boolean>)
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

    afterEach(() => {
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
      await (em as any).initSingleExtension(folder);
      expect(inits()).to.deep.equal(['init']);
      expect(infos.join('\n')).to.contain(`"${folder}" doesn't declare the app versions`);
      expect(warnings).to.deep.equal([]);
    });

    it('should load an extension without a range, with an info log', async () => {
      writeExtension(null);
      await (em as any).initSingleExtension(folder);
      expect(inits()).to.deep.equal(['init']);
      expect(infos.join('\n')).to.contain(`"${folder}" doesn't declare the app versions`);
      expect(warnings).to.deep.equal([]);
    });

    it('should load an extension whose range matches, without a warning', async () => {
      writeExtension('>=4.0.0-0 <5');
      await (em as any).initSingleExtension(folder);
      expect(inits()).to.deep.equal(['init']);
      expect(warnings).to.deep.equal([]);
    });

    it('should not load an extension whose range does not match, and not run npm install for it', async () => {
      writeExtension('>=3.0.0-0 <4', {nodeModules: false});
      await (em as any).initSingleExtension(folder);
      expect(inits()).to.deep.equal([]);
      expect(Object.keys(em.extObjects)).to.deep.equal([]);
      expect(fs.existsSync(path.join(extPath, 'node_modules'))).to.be.false;
      expect(fs.existsSync(path.join(extPath, 'package-lock.json'))).to.be.false;
      expect(warnings.join('\n')).to.contain(`Not loading extension "${folder}": it supports app versions ">=3.0.0-0 <4", this is 4.1.0`);
      // never saved as switched off: an update of the app or the extension checks it again
      expect(conf().enabled).to.be.true;
    });

    it('should not load an extension with an invalid range', async () => {
      writeExtension('version four');
      await (em as any).initSingleExtension(folder);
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
      await (em as any).initSingleExtension(folder);
      expect(inits()).to.deep.equal(['init']);
    });

    it('should load an extension whose range does not match if the admin turned it on anyway, with a warning', async () => {
      writeExtension('>=3.0.0-0 <4');
      conf().ignoreAppVersion = true;
      await (em as any).initSingleExtension(folder);
      expect(inits()).to.deep.equal(['init']);
      expect(warnings.join('\n')).to.contain(`Loading extension "${folder}" although it supports app versions ">=3.0.0-0 <4", this is 4.1.0`);
    });

    it('should load an extension as soon as its load anyway setting is turned on, and unload it when it is switched off', async () => {
      writeExtension('>=3.0.0-0 <4');
      await (em as any).initExtensions();
      expect(Object.keys(em.extObjects)).to.deep.equal([]);

      let before = ExtensionManager.getLoadSettings();
      conf().ignoreAppVersion = true;
      await em.applyLoadSettings(before);
      expect(inits()).to.deep.equal(['init']);
      expect(Object.values(em.extObjects).map(o => o.folder)).to.deep.equal([folder]);

      before = ExtensionManager.getLoadSettings();
      conf().enabled = false;
      await em.applyLoadSettings(before);
      expect(Object.keys(em.extObjects)).to.deep.equal([]);
    });

    it('should not reload an extension whose load settings did not change', async () => {
      writeExtension('>=4.0.0-0 <5');
      await (em as any).initExtensions();
      expect(inits()).to.deep.equal(['init']);

      await em.applyLoadSettings(ExtensionManager.getLoadSettings());

      expect(inits()).to.deep.equal(['init']);
    });

    it('should check the range again on reload', async () => {
      writeExtension('>=3.0.0-0 <4');
      await (em as any).initSingleExtension(folder);
      expect(inits()).to.deep.equal([]);

      writeExtension('>=4.0.0-0 <5');
      await em.reloadExtension(folder);

      expect(inits()).to.deep.equal(['init']);
    });
  });
});
