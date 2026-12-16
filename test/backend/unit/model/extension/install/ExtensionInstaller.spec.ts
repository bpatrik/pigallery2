import {expect} from 'chai';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {ExtensionInstaller} from '../../../../../../src/backend/model/extension/install/ExtensionInstaller';
import {ProjectPath} from '../../../../../../src/backend/ProjectPath';
import {TestHelper} from '../../../../../TestHelper';

// to help WebStorm to handle the test cases
declare let describe: any;
declare const before: any;
declare const beforeEach: any;
declare const afterEach: any;
declare const it: any;

describe('ExtensionInstaller', () => {
  before(TestHelper.resetConfig);

  /**
   * Whether `npm install` is needed: only if a dependency is missing or has the wrong version,
   * because `--omit=dev` would delete the dev dependencies of a developer.
   */
  describe('hasDependencies', () => {
    const extPath = path.join(__dirname, 'tmp_ext_dependencies');

    const installed = (name: string, version: string): void => {
      fs.mkdirSync(path.join(extPath, 'node_modules', name), {recursive: true});
      fs.writeFileSync(path.join(extPath, 'node_modules', name, 'package.json'), JSON.stringify({name, version}));
    };

    beforeEach(() => {
      fs.mkdirSync(extPath, {recursive: true});
    });

    afterEach(() => {
      fs.rmSync(extPath, {recursive: true, force: true});
    });

    it('should need nothing without dependencies, also without a node_modules folder', () => {
      expect(ExtensionInstaller.hasDependencies(extPath, {})).to.be.true;
      expect(ExtensionInstaller.hasDependencies(extPath, {dependencies: {}})).to.be.true;
    });

    it('should need nothing if every dependency is there in a fitting version', () => {
      installed('left-pad', '1.3.0');
      installed('@scope/lib', '2.0.0-beta.1');

      expect(ExtensionInstaller.hasDependencies(extPath, {dependencies: {'left-pad': '^1.2.0', '@scope/lib': '>=2.0.0-0'}})).to.be.true;
    });

    it('should need an install for a new dependency', () => {
      installed('left-pad', '1.3.0');

      expect(ExtensionInstaller.hasDependencies(extPath, {dependencies: {'left-pad': '^1.2.0', 'right-pad': '^1.0.0'}})).to.be.false;
    });

    it('should need an install for a dependency in the wrong version', () => {
      installed('left-pad', '1.3.0');

      expect(ExtensionInstaller.hasDependencies(extPath, {dependencies: {'left-pad': '^2.0.0'}})).to.be.false;
    });

    it('should only check that a dependency is there if it is not a version range (an url, a path, an alias)', () => {
      installed('from-git', '0.0.1');

      expect(ExtensionInstaller.hasDependencies(extPath, {dependencies: {'from-git': 'github:user/repo'}})).to.be.true;
      expect(ExtensionInstaller.hasDependencies(extPath, {dependencies: {'from-path': 'file:../lib'}})).to.be.false;
    });
  });

  describe('download', () => {
    const root = path.join(__dirname, 'tmp_ext_download');
    const originalFolder = ProjectPath.ExtensionFolder;
    const originalFetch = globalThis.fetch;

    afterEach(() => {
      ProjectPath.ExtensionFolder = originalFolder;
      globalThis.fetch = originalFetch;
      fs.rmSync(root, {recursive: true, force: true});
    });

    it('should create the extension folder if it is missing (e.g. the first extension in docker)', async () => {
      ProjectPath.ExtensionFolder = path.join(root, 'config', 'extensions');
      globalThis.fetch = async () => new Response('zip content');
      const installer = new ExtensionInstaller();
      installer.repository.getExtensionList = async () => [{
        id: 'test-extension', name: 'Test extension', url: '', zipUrl: 'http://localhost/test.zip'
      }];

      const {id, zipPath} = await installer.download('test-extension');

      expect(id).to.equal('test-extension');
      expect(fs.readFileSync(zipPath, 'utf8')).to.equal('zip content');
    });
  });
});
