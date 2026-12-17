import {expect} from 'chai';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {ExtensionConfigWrapper} from '../../../../../../src/backend/model/extension/config/ExtensionConfigWrapper';
import {TAGS} from '../../../../../../src/common/config/public/ClientConfig';
import {TestHelper} from '../../../../../TestHelper';
import {ProjectPath} from '../../../../../../src/backend/ProjectPath';
import {ExtensionConfigTemplateLoader} from '../../../../../../src/backend/model/extension/config/ExtensionConfigTemplateLoader';
import {PrivateConfigClass} from '../../../../../../src/common/config/private/PrivateConfigClass';
import {ServerExtensionsEntryConfig} from '../../../../../../src/common/config/private/subconfigs/ServerExtensionsConfig';
import {ConfigClassBuilder} from 'typeconfig/node';
import {spawnSync} from 'node:child_process';

// to help WebStorm to handle the test cases
declare let describe: any;
declare const before: any;
declare const after: any;
declare const beforeEach: any;
declare const afterEach: any;
declare const it: any;


describe('ExtensionConfigWrapper', () => {
  before(TestHelper.resetConfig);

  const get = async () => JSON.parse(JSON.stringify((await ExtensionConfigWrapper.original()).toJSON({
    attachState: true,
    attachVolatile: true,
    skipTags: {secret: true} as TAGS
  })));

  it('should load original config multiple times with the same result', async () => {
    const a = await get();
    const b = await get();
    expect(b).to.deep.equal(a);
    const c = await get();
    expect(c).to.deep.equal(a);
  });

  describe('extensions', () => {
    const tmpDir = path.join(__dirname, 'tmp_ext_config');
    let origExtFolder: string;

    const writeExtension = (folder: string, files: Record<string, string>): void => {
      fs.mkdirSync(path.join(tmpDir, folder), {recursive: true});
      fs.writeFileSync(path.join(tmpDir, folder, 'server.js'), 'module.exports.init = async () => {};');
      for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(tmpDir, folder, name), content);
      }
    };

    const engines = (range: string): string => JSON.stringify({name: 'ext', engines: {pigallery2: range}});

    beforeEach(() => {
      origExtFolder = ProjectPath.ExtensionFolder;
      ProjectPath.ExtensionFolder = tmpDir;
    });

    afterEach(() => {
      ProjectPath.ExtensionFolder = origExtFolder;
      fs.rmSync(tmpDir, {recursive: true, force: true});
    });

    after(TestHelper.resetConfig);

    it('should tell the settings page the app version range of every extension and whether it matches', async () => {
      writeExtension('matching', {'package.json': engines('>=1.0.0-0')});
      writeExtension('other-version', {'package.json': engines('<1')});
      writeExtension('no-range', {'package.json': JSON.stringify({name: 'ext'})});
      writeExtension('no-package-json', {});

      const extensions = (await get()).Extensions.extensions;

      const state = (folder: string): unknown => ({
        range: extensions[folder].appVersionRange,
        matches: extensions[folder].appVersionMatches
      });
      expect(state('matching')).to.deep.equal({range: '>=1.0.0-0', matches: true});
      expect(state('other-version')).to.deep.equal({range: '<1', matches: false});
      expect(state('no-range')).to.deep.equal({range: '', matches: true});
      expect(state('no-package-json')).to.deep.equal({range: '', matches: true});
    });

    it('should read the range again on every load', async () => {
      writeExtension('ext', {'package.json': engines('<1')});
      expect((await get()).Extensions.extensions.ext.appVersionMatches).to.be.false;

      writeExtension('ext', {'package.json': engines('>=1.0.0-0')});
      expect((await get()).Extensions.extensions.ext.appVersionMatches).to.be.true;
    });

    it('should load the config even if the config.js of an extension throws', async () => {
      writeExtension('broken', {'config.js': 'throw new Error("built for another app version");'});

      const extensions = (await get()).Extensions.extensions;

      expect(extensions.broken.path).to.equal('broken');
    });
  });

  /**
   * The admin replaced the folder of an extension and restarted the app: config.json still has the values of the old config.js.
   */
  describe('saved settings of an extension after its config.js changed', () => {
    const tmpDir = path.join(__dirname, 'tmp_ext_saved_settings');
    const extFolder = path.join(tmpDir, 'extensions');
    let origExtFolder: string;
    let origWarn: typeof console.warn;
    let warnings: string[];
    let configPath: string;

    // options: the JS code of the options of each setting
    const writeExtension = (folder: string, settings: Record<string, {options: string, def: unknown}>): void => {
      fs.mkdirSync(path.join(extFolder, folder), {recursive: true});
      fs.writeFileSync(path.join(extFolder, folder, 'server.js'), 'module.exports.init = async () => {};');
      fs.writeFileSync(path.join(extFolder, folder, 'config.js'), `
const {SubConfigClass, ConfigProperty} = require('typeconfig/common');
class Settings {
  constructor() {
    ${Object.entries(settings).map(([k, v]) => `this.${k} = ${JSON.stringify(v.def)};`).join('\n    ')}
  }
}
const options = {${Object.entries(settings).map(([k, v]) => `${k}: ${v.options}`).join(', ')}};
for (const key of Object.keys(options)) {
  Object.defineProperty(Settings.prototype, key, ConfigProperty(options[key])(Settings.prototype, key));
}
const Template = SubConfigClass({softReadonly: true})(Settings);
module.exports.initConfig = (e) => e.setConfigTemplate(Template);
`);
    };

    // a new process has read none of the config.js files yet
    const restart = (): void => {
      (ExtensionConfigTemplateLoader.Instance as any).extensionList = [];
      (ExtensionConfigTemplateLoader.Instance as any).extensionTemplates = [];
      ExtensionConfigTemplateLoader.clearRequireCache(extFolder);
    };

    const entry = (config: PrivateConfigClass, folder: string): ServerExtensionsEntryConfig =>
      config.Extensions.extensions[folder] as ServerExtensionsEntryConfig;
    const settings = (config: PrivateConfigClass, folder: string): Record<string, unknown> =>
      entry(config, folder).configs as unknown as Record<string, unknown>;
    const plain = (config: PrivateConfigClass, folder: string): unknown => JSON.parse(JSON.stringify(settings(config, folder)));

    const str = (def: string) => ({options: '{type: "string"}', def});
    const num = (def: number) => ({options: '{type: "unsignedInt"}', def});

    beforeEach(async () => {
      origExtFolder = ProjectPath.ExtensionFolder;
      ProjectPath.ExtensionFolder = extFolder;
      origWarn = console.warn;
      warnings = [];
      console.warn = (...args: unknown[]): void => {
        warnings.push(args.map(a => String(a)).join(' '));
      };
      restart();
      writeExtension('changed', {first: str('def'), value: num(1)});
      writeExtension('other', {name: str('def')});
      configPath = (ConfigClassBuilder.attachPrivateInterface(await ExtensionConfigWrapper.original()).__options as { configPath: string }).configPath;

      const saved = await ExtensionConfigWrapper.original(false, true);
      Object.assign(settings(saved, 'changed'), {first: 'admin', value: 50});
      Object.assign(entry(saved, 'changed'), {enabled: false, ignoreAppVersion: true, linkedPages: ['page']});
      settings(saved, 'other')['name'] = 'admin';
      saved.Messaging.Email.emailFrom = 'kept@example.com';
      saved.Jobs.maxSavedProgress = 77;
      await saved.save();
    });

    afterEach(() => {
      console.warn = origWarn;
      ProjectPath.ExtensionFolder = origExtFolder;
      restart();
      fs.rmSync(configPath, {force: true});
      fs.rmSync(tmpDir, {recursive: true, force: true});
    });

    after(TestHelper.resetConfig);

    const expectRestKept = (config: PrivateConfigClass): void => {
      expect(entry(config, 'changed').enabled).to.be.false;
      expect(entry(config, 'changed').ignoreAppVersion).to.be.true;
      expect(entry(config, 'changed').linkedPages).to.deep.equal(['page']);
      expect(plain(config, 'other')).to.deep.equal({name: 'admin'});
      expect(config.Messaging.Email.emailFrom).to.equal('kept@example.com');
      expect(config.Jobs.maxSavedProgress).to.equal(77);
    };

    for (const change of [
      {name: 'another type', value: {options: '{type: "boolean"}', def: true}},
      {name: 'a new max', value: {options: '{type: "unsignedInt", max: 10}', def: 1}},
      {name: 'a new constraint', value: {options: '{type: "unsignedInt", constraint: {assert: (v) => v < 10}}', def: 1}},
      {name: 'a removed enum value', value: {options: '{type: {0: "a", 1: "b", a: 0, b: 1}}', def: 0}},
      {name: 'a list', value: {options: '{type: "array", arrayType: "string"}', def: ['x']}},
    ]) {
      it(`should reset only the settings of that extension: ${change.name}`, async () => {
        const file = fs.readFileSync(configPath, 'utf8');
        writeExtension('changed', {first: str('def'), value: change.value});
        restart();

        const running = ExtensionConfigWrapper.originalSync();
        const original = await ExtensionConfigWrapper.original(false, true);

        for (const config of [running, original]) {
          expect(plain(config, 'changed')).to.deep.equal({first: 'def', value: change.value.def});
          expectRestKept(config);
        }
        // logged once, not on every read of the config
        expect(warnings.length).to.equal(1);
        expect(warnings[0]).to.contain('"changed"');
        // the old values stay until the next save
        expect(fs.readFileSync(configPath, 'utf8')).to.equal(file);
      });
    }

    it('should save the settings afterwards', async () => {
      writeExtension('changed', {first: str('def'), value: {options: '{type: "boolean"}', def: true}});
      restart();

      const original = await ExtensionConfigWrapper.original(false, true);
      settings(original, 'changed')['value'] = false;
      await original.save();
      restart();

      const saved = await ExtensionConfigWrapper.original(false, true);
      expect(plain(saved, 'changed')).to.deep.equal({first: 'def', value: false});
      expectRestKept(saved);
    });

    it('should keep the values that still fit a config.js with new and removed settings', async () => {
      writeExtension('changed', {value: num(1), added: str('new')});
      restart();

      const original = await ExtensionConfigWrapper.original(false, true);
      expect(plain(original, 'changed')).to.deep.equal({value: 50, added: 'new'});
      expectRestKept(original);
      expect(warnings).to.deep.equal([]);
    });

    it('should not check the settings of the other extensions against the bad values of one', async () => {
      const max = '{type: "unsignedInt", constraint: {assert: (v, root) => v < 10}}';
      writeExtension('changed', {first: str('def'), value: {options: max, def: 1}});
      writeExtension('other', {name: str('def'), added: num(3)});
      restart();

      expect(plain(ExtensionConfigWrapper.originalSync(), 'other')).to.deep.equal({name: 'admin', added: 3});
    });

    it('should still fail on a bad value of the app itself', async () => {
      const broken = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {Map: {enabled: unknown}};
      broken.Map.enabled = 'not a boolean';
      fs.writeFileSync(configPath, JSON.stringify(broken));

      let err: Error | null = null;
      try {
        await ExtensionConfigWrapper.original(false, true);
      } catch (e) {
        err = e as Error;
      }
      expect(err?.message).to.contain('Can\'t read the config file');
    });

    it('should not reset the settings of the extensions at start when an enforced user has a plain password', () => {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {Users: {enforcedUsers: unknown[]}};
      config.Users.enforcedUsers = [{name: 'enforced', role: 'Admin', password: 'pass'}];
      // its own file: only a new process loads the Config of the app
      const file = path.join(tmpDir, 'config.json');
      fs.writeFileSync(file, JSON.stringify(config));

      const module = path.join(__dirname, '../../../../../../src/common/config/private/Config.js');
      const run = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(module)})`, '--',
        '--config-path=' + file, '--Extensions-folder=' + extFolder,
        '--Media-folder=' + tmpDir, '--Media-tempFolder=' + path.join(tmpDir, 'tmp'), '--Database-dbFolder=' + tmpDir], {encoding: 'utf8'});
      expect(run.status, run.stderr).to.equal(0);

      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(saved.Users.enforcedUsers[0].password).to.equal('');
      expect(saved.Extensions.extensions.other.configs.name).to.equal('admin');
      expect(saved.Extensions.extensions.changed.configs.value).to.equal(50);
    });
  });
});
