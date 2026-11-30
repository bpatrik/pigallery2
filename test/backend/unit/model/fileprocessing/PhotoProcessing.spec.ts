import {expect} from 'chai';
import {Config} from '../../../../../src/common/config/private/Config';
import {ProjectPath} from '../../../../../src/backend/ProjectPath';
import * as path from 'node:path';
import {PhotoProcessing} from '../../../../../src/backend/model/fileaccess/fileprocessing/PhotoProcessing';
import {TestHelper} from '../../../../TestHelper';
import * as fs from 'node:fs';
import {FaceRegion} from '../../../../../src/common/entities/PhotoDTO';
import {PersonEntry} from '../../../../../src/backend/model/database/enitites/person/PersonEntry';


describe('PhotoProcessing', () => {
  before(TestHelper.resetConfig);

  it('should generate converted gif file path', async () => {

    TestHelper.resetConfig();
    Config.Media.Photo.thumbnailSizes = [];
    ProjectPath.ImageFolder = path.join(__dirname, './../../../assets');
    const gifPath = path.join(ProjectPath.ImageFolder, 'earth.gif');


    for (const thSize of Config.Media.Photo.thumbnailSizes) {
      Config.Media.Photo.animateGif = true;

      expect(await PhotoProcessing
        .isValidConvertedPath(PhotoProcessing.generateConvertedPath(gifPath, thSize)))
        .to.be.true;

      Config.Media.Photo.animateGif = false;
      expect(await PhotoProcessing
        .isValidConvertedPath(PhotoProcessing.generateConvertedPath(gifPath, thSize)))
        .to.be.true;
    }

  });


  it('should generate converted thumbnail path', async () => {

    TestHelper.resetConfig();
    Config.Media.Photo.thumbnailSizes = [10, 20];
    ProjectPath.ImageFolder = path.join(__dirname, './../../../assets');
    const photoPath = path.join(ProjectPath.ImageFolder, 'test_png.png');

    for (const thSize of Config.Media.Photo.thumbnailSizes) {
      expect(await PhotoProcessing
        .isValidConvertedPath(PhotoProcessing.generateConvertedPath(photoPath, thSize)))
        .to.be.true;


      expect(await PhotoProcessing
        .isValidConvertedPath(PhotoProcessing.generateConvertedPath(photoPath + 'noPath', thSize)))
        .to.be.false;
    }


    expect(await PhotoProcessing
      .isValidConvertedPath(PhotoProcessing.generateConvertedPath(photoPath, 30)))
      .to.be.false;

  });

  describe('person thumbnail', () => {
    const personOn = (face: FaceRegion): PersonEntry => ({
      name: face.name,
      cache: {
        sampleRegion: {
          media: {
            name: 'test_png.png',
            directory: {path: './', name: '.'},
            metadata: {size: {width: 26, height: 26}, faces: [face]}
          }
        }
      }
    }) as unknown as PersonEntry;

    beforeEach(() => {
      TestHelper.resetConfig();
      fs.rmSync(TestHelper.TMP_DIR, {recursive: true, force: true});
      fs.mkdirSync(TestHelper.TMP_DIR, {recursive: true});
      Config.Media.folder = path.join(__dirname, './../../../assets');
      Config.Media.tempFolder = path.join(TestHelper.TMP_DIR, 'tmp');
      ProjectPath.reset();
      PhotoProcessing.init();
    });

    afterEach(() => {
      fs.rmSync(TestHelper.TMP_DIR, {recursive: true, force: true});
    });

    it('should cut the face region', async () => {
      const thumbnail = await PhotoProcessing.generatePersonThumbnail(
        personOn({name: 'raspberry', box: {height: 18, left: 3, top: 8, width: 21}}));
      expect(fs.statSync(thumbnail).size).to.be.greaterThan(0);
    });

    it('should use the whole photo for a face without a region', async () => {
      // e.g. a person tag that names a person, but marks no face region
      const face: FaceRegion = {name: 'raspberry'};
      const mediaPath = path.join(ProjectPath.ImageFolder, 'test_png.png');
      const thPath = PhotoProcessing.generatePersonThumbnailPath(mediaPath, face, Config.Media.Photo.personThumbnailSize);

      const thumbnail = await PhotoProcessing.generatePersonThumbnail(personOn(face));

      expect(thumbnail).to.equal(thPath);
      expect(fs.statSync(thumbnail).size).to.be.greaterThan(0);
      expect(thPath).to.not.equal(PhotoProcessing.generatePersonThumbnailPath(
        mediaPath, {name: 'raspberry', box: {height: 18, left: 3, top: 8, width: 21}}, Config.Media.Photo.personThumbnailSize));
    });
  });

});
