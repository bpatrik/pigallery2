import {expect} from 'chai';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {ExtensionConfigWrapper} from '../../../../../../src/backend/model/extension/config/ExtensionConfigWrapper';
import {TAGS} from '../../../../../../src/common/config/public/ClientConfig';
import {TestHelper} from '../../../../../TestHelper';
import {ProjectPath} from '../../../../../../src/backend/ProjectPath';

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
});
