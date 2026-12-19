import {expect} from 'chai';
import * as fs from 'node:fs';
import * as path from 'node:path';
import sharp from 'sharp';
import {Config} from '../../../../../src/common/config/private/Config';
import {ProjectPath} from '../../../../../src/backend/ProjectPath';
import {PhotoProcessing} from '../../../../../src/backend/model/fileaccess/fileprocessing/PhotoProcessing';
import {MediaRendererInput, PhotoWorker, SvgRendererInput, ThumbnailSourceType} from '../../../../../src/backend/model/fileaccess/PhotoWorker';
import {TestHelper} from '../../../../TestHelper';

describe('PhotoWorker', () => {
  before(TestHelper.resetConfig);

  const assets = path.join(__dirname, '/../../../assets');
  const originalFromImage = PhotoWorker.renderFromImage;
  const originalFromVideo = PhotoWorker.renderFromVideo;
  const FULL = 'first half, second half';

  beforeEach(() => {
    TestHelper.resetConfig();
    fs.rmSync(TestHelper.TMP_DIR, {recursive: true, force: true});
    fs.mkdirSync(TestHelper.TMP_DIR, {recursive: true});
    Config.Media.folder = assets;
    Config.Media.tempFolder = path.join(TestHelper.TMP_DIR, 'tmp');
    ProjectPath.reset();
    PhotoProcessing.init();
  });

  afterEach(() => {
    PhotoWorker.renderFromImage = originalFromImage;
    PhotoWorker.renderFromVideo = originalFromVideo;
    fs.rmSync(TestHelper.TMP_DIR, {recursive: true, force: true});
  });

  /** Replaces the renderers with one that stops half way, until finish() is called */
  const stopHalfWay = (): { halfWritten: Promise<void>, finish: () => void } => {
    let finish!: () => void;
    let onHalfWritten!: () => void;
    const finished = new Promise<void>(resolve => finish = resolve);
    const halfWritten = new Promise<void>(resolve => onHalfWritten = resolve);
    PhotoWorker.renderFromImage = PhotoWorker.renderFromVideo = async (input: MediaRendererInput | SvgRendererInput): Promise<void> => {
      fs.writeFileSync(input.outPath!, 'first half');
      onHalfWritten();
      await finished;
      fs.appendFileSync(input.outPath!, ', second half');
    };
    return {halfWritten, finish};
  };

  const generators: Record<string, () => Promise<string>> = {
    photo: () => PhotoProcessing.generateThumbnail(path.join(assets, 'test_png.png'), 240, ThumbnailSourceType.Photo, false),
    video: () => PhotoProcessing.generateThumbnail(path.join(assets, 'video.mp4'), 240, ThumbnailSourceType.Video, false),
    svg: () => PhotoProcessing.renderSVGString('<svg/>', 32, path.join(ProjectPath.TempFolder, 'icon.png'))
  };

  for (const [name, generate] of Object.entries(generators)) {
    it('should not hand out a half-written file to a second request: ' + name, async () => {
      const {halfWritten, finish} = stopHalfWay();
      const read = (file: string): string => fs.readFileSync(file, 'utf8');

      const first = generate().then(read);
      await halfWritten;
      const second = generate().then(read);
      // the second request either returns by now (with the half-written file) or waits for the render
      await Promise.race([second, new Promise(resolve => setTimeout(resolve, 100))]);
      finish();

      expect(await Promise.all([first, second])).to.deep.equal([FULL, FULL]);
    });
  }

  describe('render', () => {
    const outDir = path.join(TestHelper.TMP_DIR, 'out');

    beforeEach(() => fs.mkdirSync(outDir));

    const input = (mediaPath: string): MediaRendererInput => ({
      type: ThumbnailSourceType.Photo,
      mediaPath,
      outPath: path.join(outDir, 'thumb ű.webp'),
      size: 10,
      makeSquare: false,
      quality: 80,
      useLanczos3: true,
      smartSubsample: false,
      sharpOptions: {},
      animate: false
    });

    it('should replace an existing file and leave no temporary file', async () => {
      const i = input(path.join(assets, 'test_png.png'));
      fs.writeFileSync(i.outPath!, 'broken');
      await PhotoWorker.render(i);
      expect((await sharp(fs.readFileSync(i.outPath!)).metadata()).format).to.equal('webp');
      expect(fs.readdirSync(outDir)).to.deep.equal(['thumb ű.webp']);
    });

    it('should render a video to webp', async () => {
      const i = {...input(path.join(assets, 'video.mp4')), type: ThumbnailSourceType.Video};
      await PhotoWorker.render(i);
      expect((await sharp(fs.readFileSync(i.outPath!)).metadata()).format).to.equal('webp');
      expect(fs.readdirSync(outDir)).to.deep.equal(['thumb ű.webp']);
    });

    it('should succeed while the existing file is being read', async () => {
      // Windows can't replace an open file
      const i = input(path.join(assets, 'test_png.png'));
      fs.writeFileSync(i.outPath!, 'from another render');
      const fd = fs.openSync(i.outPath!, 'r');
      try {
        await PhotoWorker.render(i);
      } finally {
        fs.closeSync(fd);
      }
      expect(fs.readdirSync(outDir)).to.deep.equal(['thumb ű.webp']);
    });

    it('should leave no file after an error', async () => {
      PhotoWorker.renderFromImage = async (inp): Promise<void> => {
        fs.writeFileSync(inp.outPath!, 'first half');
        throw new Error('disk full');
      };
      let error: unknown = null;
      await PhotoWorker.render(input('any.jpg')).catch((e: unknown) => error = e);
      expect(String(error)).to.contain('disk full');
      expect(fs.readdirSync(outDir)).to.deep.equal([]);
    });
  });
});
