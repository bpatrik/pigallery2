import {expect} from 'chai';
import { readFile } from 'node:fs/promises';
import {ExtensionRepository} from '../../../../../../src/backend/model/extension/install/ExtensionRepository';
import {ProjectPath} from '../../../../../../src/backend/ProjectPath';
import path = require('node:path');
import {TestHelper} from '../../../../../TestHelper';

// to help WebStorm to handle the test cases
declare let describe: any;
declare const before: any;
declare const it: any;


describe('ExtensionRepository', () => {
  before(TestHelper.resetConfig);

  it('should parse MD repo file', async () => {

    const text = await readFile(path.join(ProjectPath.Root,'extension/REPOSITORY.md'), 'utf8');
    const extensions = (new ExtensionRepository()).repoMD(text);
    expect(extensions[0].id).to.deep.equal('sample-extension');
  });

  it('should parse a manual-install extension without a zip URL', () => {
    const text = `# Pigallery2 extension repository

|     **Name**     | **Url** | **Readme** | **Download** |   |
|:----------------:|:--------:|:----------:|:------------:|---|
| Manual extension | [manual](https://example.com/manual) | [README.md](https://example.com/readme) | |   |`;
    const extensions = (new ExtensionRepository()).repoMD(text);

    expect(extensions).to.have.length(1);
    expect(extensions[0].id).to.equal('manual-extension');
    expect(extensions[0].url).to.equal('https://example.com/manual');
    expect(extensions[0].zipUrl).to.equal(undefined);
  });

  it('should keep a plain text url that is not a markdown link', () => {
    const text = `# Pigallery2 extension repository

|     **Name**     | **Url** | **Readme** | **Download** |   |
|:----------------:|:--------:|:----------:|:------------:|---|
| Plain extension | https://example.com/plain | [README.md](https://example.com/readme) | |   |`;
    const extensions = (new ExtensionRepository()).repoMD(text);

    expect(extensions).to.have.length(1);
    expect(extensions[0].url).to.equal('https://example.com/plain');
  });

  it('should find the table also with other spacing or indented', () => {
    const text = `# Pigallery2 extension repository

  | **Name** | **Url** | **Readme** | **Download** |
  |:---:|:---:|:---:|:---:|
  | Spaced extension | [spaced](https://example.com/spaced) | [README.md](https://example.com/readme) | [main.zip](https://example.com/main.zip) |`;
    const extensions = (new ExtensionRepository()).repoMD(text);

    expect(extensions.map(e => e.id)).to.deep.equal(['spaced-extension']);
    expect(extensions[0].zipUrl).to.equal('https://example.com/main.zip');
  });

  it('should list nothing without the table, not the lines of the file', () => {
    const text = `# Pigallery2 extension repository

The extensions moved.`;

    expect((new ExtensionRepository()).repoMD(text)).to.deep.equal([]);
  });

  it('should stop at the end of the table', () => {
    const text = `|     **Name**     | **Url** | **Readme** | **Download** |   |
|:----------------:|:--------:|:----------:|:------------:|---|
| Manual extension | [manual](https://example.com/manual) | [README.md](https://example.com/readme) | |   |

Some notes after the table.`;

    expect((new ExtensionRepository()).repoMD(text).map(e => e.id)).to.deep.equal(['manual-extension']);
  });
});
