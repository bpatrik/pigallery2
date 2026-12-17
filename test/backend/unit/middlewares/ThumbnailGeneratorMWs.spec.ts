import * as path from 'node:path';
import {promises as fsp} from 'node:fs';
import {Request, Response} from 'express';
import {expect} from 'chai';
import {Config} from '../../../../src/common/config/private/Config';
import {ProjectPath} from '../../../../src/backend/ProjectPath';
import {ThumbnailGeneratorMWs} from '../../../../src/backend/middlewares/thumbnail/ThumbnailGeneratorMWs';
import {PhotoProcessing} from '../../../../src/backend/model/fileaccess/fileprocessing/PhotoProcessing';
import {ContentWrapper} from '../../../../src/common/entities/ContentWrapper';
import {DirectoryPathDTO} from '../../../../src/common/entities/DirectoryDTO';
import {MediaDTO} from '../../../../src/common/entities/MediaDTO';
import {PersonEntry} from '../../../../src/backend/model/database/enitites/person/PersonEntry';
import {TestHelper} from '../../../TestHelper';

describe('ThumbnailGeneratorMWs', () => {
  const tmpDir = path.join(TestHelper.TMP_DIR, 'thumbnail-info');
  const originalReaddir = fsp.readdir;
  let readFolders: string[];

  before(TestHelper.resetConfig);

  beforeEach(async () => {
    Config.Media.folder = path.join(tmpDir, 'images');
    Config.Media.tempFolder = path.join(tmpDir, 'tmp');
    Config.Media.Photo.iconSize = 45;
    Config.Media.Photo.thumbnailSizes = [320, 1080];
    Config.Media.Photo.animateGif = true;
    await fsp.rm(tmpDir, {recursive: true, force: true});
    await fsp.mkdir(tmpDir, {recursive: true});
    ProjectPath.reset();
    readFolders = [];
    (fsp as any).readdir = (folder: string, ...args: unknown[]) => {
      readFolders.push(folder);
      return (originalReaddir as any)(folder, ...args);
    };
  });

  afterEach(async () => {
    fsp.readdir = originalReaddir;
    TestHelper.resetConfig();
    await fsp.rm(tmpDir, {recursive: true, force: true});
  });

  const addThumbnail = async (directory: DirectoryPathDTO, name: string, size: number): Promise<void> => {
    const file = PhotoProcessing.generateConvertedPath(path.join(ProjectPath.ImageFolder, directory.path, directory.name, name), size);
    await fsp.mkdir(path.dirname(file), {recursive: true});
    await fsp.writeFile(file, '');
  };

  const photos = (directory: DirectoryPathDTO, ...names: string[]): MediaDTO[] =>
    names.map(name => ({name, directory}) as MediaDTO);

  const decorate = (cw: ContentWrapper): Promise<void> =>
    new Promise((resolve, reject) => {
      void ThumbnailGeneratorMWs.addThumbnailInformation({resultPipe: cw} as Request, {} as Response,
        (err?: unknown) => err ? reject(err as Error) : resolve());
    });

  const search = async (media: MediaDTO[]): Promise<(number | undefined)[]> => {
    await decorate({searchResult: {media}} as ContentWrapper);
    return media.map(m => m.missingThumbnails);
  };

  const bit = (size: number): number => Config.Media.Photo.generateThumbnailMap()[size];
  const all = (): number => bit(45) + bit(320) + bit(1080);

  it('should mark the missing sizes of the photos of a search', async () => {
    const dir = {path: './', name: 'Árvíztűrő'};
    await addThumbnail(dir, 'tükörfúrógép.jpg', 320);
    for (const size of [45, 320, 1080]) {
      await addThumbnail(dir, 'full.jpg', size);
    }
    await addThumbnail(dir, 'animated.gif', 45);
    const notConverted = {path: './', name: 'not converted'};

    expect(await search([
      ...photos(dir, 'tükörfúrógép.jpg', 'full.jpg', 'animated.gif', 'new.jpg'),
      ...photos(notConverted, '1.jpg', '2.jpg', '3.jpg', '4.jpg')
    ])).to.deep.equal([bit(45) + bit(1080), undefined, bit(320) + bit(1080), all(), all(), all(), all(), all()]);
  });

  it('should not mix up photos with the same name in different folders', async () => {
    const a = {path: './', name: 'a'};
    const b = {path: 'a/', name: 'a'};
    await addThumbnail(b, '1.jpg', 320);
    expect(await search([...photos(a, '1.jpg', '2.jpg', '3.jpg'), ...photos(b, '1.jpg', '2.jpg', '3.jpg')]))
      .to.deep.equal([all(), all(), all(), bit(45) + bit(1080), all(), all()]);
  });

  it('should read every folder only once', async () => {
    const a = {path: './', name: 'a'};
    const b = {path: './', name: 'b'};
    // the search result is not ordered by folder
    await search([...photos(a, '1.jpg', '2.jpg'), ...photos(b, '1.jpg', '2.jpg', '3.jpg'), ...photos({...a}, '3.jpg', '4.jpg')]);
    expect(readFolders.sort()).to.deep.equal(['a', 'b'].map(d => path.join(ProjectPath.TranscodedFolder, d)));
  });

  it('should not read a whole folder for a few photos', async () => {
    const dir = {path: './', name: 'huge'};
    await addThumbnail(dir, '1.jpg', 320);
    expect(await search(photos(dir, '1.jpg', '2.jpg'))).to.deep.equal([bit(45) + bit(1080), all()]);
    expect(readFolders).to.deep.equal([]);
  });

  it('should mark the missing sizes of a directory listing', async () => {
    const dir = {path: './', name: '.'};
    await addThumbnail(dir, '1.jpg', 320);
    // the media of a directory listing have no directory
    const media = ['1.jpg', '2.jpg', '3.jpg'].map(name => ({name}) as MediaDTO);
    await decorate({directory: {...dir, media}} as ContentWrapper);
    expect(media.map(m => m.missingThumbnails)).to.deep.equal([bit(45) + bit(1080), all(), all()]);
  });

  describe('persons', () => {
    const person = (name: string, sampleRegion: unknown): PersonEntry => ({name, cache: {count: 1, sampleRegion}}) as unknown as PersonEntry;
    const withRegion = person('Alice', {
      media: {
        name: 'a.jpg', directory: {path: './', name: '.'},
        metadata: {faces: [{name: 'Alice', box: {left: 1, top: 1, width: 5, height: 5}}]}
      }
    });

    it('should mark the persons who can not have a thumbnail', () => {
      const persons = [withRegion, person('Only On Video', null)];
      let error: unknown;
      ThumbnailGeneratorMWs.addThumbnailInfoForPersons({resultPipe: persons} as Request, {} as Response, (e?: unknown) => error = e);
      expect(error).to.equal(undefined);
      expect(persons.map(p => [p.missingThumbnail, p.noThumbnail])).to.deep.equal([[true, undefined], [undefined, true]]);
    });

    it('should answer with not found for the thumbnail of a person who can not have one', async () => {
      let status: number | undefined;
      let nextCalled = false;
      await ThumbnailGeneratorMWs.generatePersonThumbnail({resultPipe: person('Only On Video', null)} as Request,
        {sendStatus: (s: number) => status = s} as unknown as Response, () => nextCalled = true);
      expect(status).to.equal(404);
      expect(nextCalled).to.equal(false);
    });
  });
});
