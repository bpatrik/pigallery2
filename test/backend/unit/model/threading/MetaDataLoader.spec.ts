import sharp from 'sharp';
import {DatabaseType} from '../../../../../src/common/config/Enums';
import {expect} from 'chai';
import {MetadataLoader} from '../../../../../src/backend/model/fileaccess/MetadataLoader';
import {Utils} from '../../../../../src/common/Utils';
import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';
import {PhotoProcessing} from '../../../../../src/backend/model/fileaccess/fileprocessing/PhotoProcessing';
import {VideoProcessing} from '../../../../../src/backend/model/fileaccess/fileprocessing/VideoProcessing';
import {Config} from '../../../../../src/common/config/private/Config';
import {FFmpeg} from '../../../../../src/backend/model/FFmpeg';
import {TestHelper} from '../../../../TestHelper';
import {Logger} from '../../../../../src/backend/Logger';

declare const before: any;

function getFileModificationTime(filename: string): Promise<Date | null> {
  return new Promise((resolve, reject) => {
    fs.stat(filename, (err, stats) => {
      if (err) {
        reject(err);
      } else {
        resolve(stats.mtime);
      }
    });
  });
}

describe('MetadataLoader', () => {
  before(TestHelper.resetConfig);
  // loading default settings (this might have been changed by other tests)

  before(() => {
    Config.Database.type = DatabaseType.sqlite;
    Config.Faces.enabled = true;
    Config.Faces.keywordsToPersons = true;
    Config.Extensions.enabled = false;
  });


  it('should load heic', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/parsingfromheic.heic'));
    const expected = require(path.join(__dirname, '/../../../assets/parsingfromheic.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should load png', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/test_png.png'));
    const expected = require(path.join(__dirname, '/../../../assets/test_png.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should load png with faces and dates', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/png_with_faces_and_dates.png'));
    const expected = require(path.join(__dirname, '/../../../assets/png_with_faces_and_dates.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });


  it('should load png with description', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/title_caption/description.png'));
    const expected = require(path.join(__dirname, '/../../../assets/title_caption/description.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should load image with metadata saved by digikam', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/title_caption/digikam.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/title_caption/digikam.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should load jpg', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/test image öüóőúéáű-.,.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/test image öüóőúéáű-.,.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should load miss dated jpg', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/date_issue.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/date_issue.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should load xmp section dc:subject into keywords', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/xmp/xmp_subject.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/xmp/xmp_subject.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should load Rating and not overwrite its value by RatingPercent', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/two_ratings.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/two_ratings.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should load jpg 2', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/old_photo.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/old_photo.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });
  it('should load special names', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/special_names.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/special_names.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });
  it('should load jpg with special characters', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/Chars.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/Chars.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });
  it('should load jpg with special characters saved by exiftool', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/Chars_exiftool.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/Chars_exiftool.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should load jpg with timestamps, timezone AEST (UTC+10) and gps (UTC)', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/timestamps/sydney_opera_house.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/timestamps/sydney_opera_house.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });
  it('should load jpg with timestamps and gps (UTC) and calculate offset +10', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/timestamps/sydney_opera_house_no_tsoffset_but_gps_utc.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/timestamps/sydney_opera_house_no_tsoffset_but_gps_utc.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });
  it('should load jpg with timestamps, timezone BST (UTC+1) and gps (UTC)', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/timestamps/big_ben.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/timestamps/big_ben.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });
  it('should load jpg whose XMP segment starts right before the end of exifr\'s first chunk', async () => {
    // big_ben.jpg with its XMP segment moved to byte 65508 (by an APP4 filler):
    // exifr's chunked reader returns only errors for it (https://github.com/MikeKovarik/exifr/issues/141)
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/timestamps/big_ben_xmp_at_64k.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/timestamps/big_ben_xmp_at_64k.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });
  it('should load jpg with timestamps and gps (UTC) and calculate offset +1', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/timestamps/big_ben_no_tsoffset_but_gps_utc.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/timestamps/big_ben_no_tsoffset_but_gps_utc.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });
  it('should load jpg with timestamps and gps (UTC) and calculate offset +1, but GPS is off by 1 min', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/timestamps/big_ben_no_tsoffset_but_gps_utc_off_by_1min.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/timestamps/big_ben_no_tsoffset_but_gps_utc_off_by_1min.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });
  it('should load jpg with timestamps and gps (UTC) and calculate offset +1, but GPS is off by 1 min - no XMP GPS', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/timestamps/big_ben_no_tsoffset_but_gps_utc_off_by_1min_no_xmpgps.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/timestamps/big_ben_no_tsoffset_but_gps_utc_off_by_1min_no_xmpgps.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });
  it('should load jpg with timestamps but no offset and no GPS to calculate it from', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/timestamps/big_ben_only_time.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/timestamps/big_ben_only_time.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  describe('file handles', () => {
    // A FileHandle that is left for the garbage collector crashes the app on Node 26 (#1408)
    const dir = path.join(TestHelper.TMP_DIR, 'metadata_file_handles');
    const originalOpen = fs.promises.open;
    let handles: fs.promises.FileHandle[];

    beforeEach(() => {
      fs.mkdirSync(dir, {recursive: true});
      handles = [];
      fs.promises.open = async (...args: Parameters<typeof originalOpen>): Promise<fs.promises.FileHandle> => {
        const handle = await originalOpen(...args);
        handles.push(handle);
        return handle;
      };
    });

    afterEach(() => {
      fs.promises.open = originalOpen;
      fs.rmSync(dir, {recursive: true, force: true});
    });

    const expectAllClosed = (): void => {
      expect(handles.length).to.be.greaterThan(0);
      expect(handles.map(h => h.fd)).to.deep.equal(handles.map(() => -1));
    };

    it('should close the file of an empty photo', async () => {
      const file = path.join(dir, 'empty.jpg');
      fs.writeFileSync(file, '');
      await MetadataLoader.loadPhotoMetadata(file);
      expectAllClosed();
    });

    it('should close the file of a one byte photo', async () => {
      const file = path.join(dir, 'one_byte.jpg');
      fs.writeFileSync(file, 'x');
      await MetadataLoader.loadPhotoMetadata(file);
      expectAllClosed();
    });

    it('should close the file of a photo', async () => {
      await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/test image öüóőúéáű-.,.jpg'));
      expectAllClosed();
    });
  });

  describe('unreadable media', () => {
    const dir = path.join(TestHelper.TMP_DIR, 'metadata_unreadable_media');
    const originalWarn = Logger.warn;
    let warnings: string[];

    beforeEach(() => {
      fs.mkdirSync(dir, {recursive: true});
      warnings = [];
      Logger.warn = (...args: unknown[]): void => {
        warnings.push(args.join(' '));
      };
    });

    afterEach(() => {
      Logger.warn = originalWarn;
      fs.rmSync(dir, {recursive: true, force: true});
    });

    it('should warn about a video that was cut off while recording (no moov) #1426', async () => {
      // drop the moov box (it follows ftyp in the test video), like a recording that never finished
      const video = fs.readFileSync(path.join(__dirname, '/../../../assets/video.mp4'));
      const ftypSize = video.readUInt32BE(0);
      const moovSize = video.readUInt32BE(ftypSize);
      const file = path.join(dir, 'cut_off.mp4');
      fs.writeFileSync(file, Buffer.concat([video.subarray(0, ftypSize), video.subarray(ftypSize + moovSize)]));

      const metadata = await MetadataLoader.loadVideoMetadata(file);

      expect(metadata.fileSize).to.equal(fs.statSync(file).size);
      expect(warnings.length).to.equal(1);
      expect(warnings[0]).to.contain(file);
      expect(warnings[0]).to.contain('moov atom not found');
    });

    it('should warn about a broken photo, but keep it', async () => {
      const file = path.join(dir, 'broken.jpg');
      fs.writeFileSync(file, 'not a photo');

      const metadata = await MetadataLoader.loadPhotoMetadata(file);

      expect(metadata.fileSize).to.equal(fs.statSync(file).size);
      expect(warnings.length).to.equal(1);
      expect(warnings[0]).to.contain(file);
    });

    it('should not warn about a readable video or photo', async () => {
      await MetadataLoader.loadVideoMetadata(path.join(__dirname, '/../../../assets/video.mp4'));
      await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/test_png.png'));
      expect(warnings).to.deep.equal([]);
    });
  });

  describe('sidecar', () => {
    it('should load sidecar file with file extension for video', async () => {
      const data = await MetadataLoader.loadVideoMetadata(path.join(__dirname, '/../../../assets/sidecar/bunny_1sec.mp4'));
      const expected = require(path.join(__dirname, '/../../../assets/sidecar/bunny_1sec.json'));
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });

    it('should load sidecar file without file extension for video', async () => {
      const data = await MetadataLoader.loadVideoMetadata(path.join(__dirname, '/../../../assets/sidecar/bunny_1sec_v2.mp4'));
      const expected = require(path.join(__dirname, '/../../../assets/sidecar/bunny_1sec.json'));//sidecar "bunny_1sec_v2.xmp" is identical to "bunny_1sec.mp4.xmp" so we expect the same result
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });

    it('should retrieve both keywords from sidecar file for video', async () => {
      const data = await MetadataLoader.loadVideoMetadata(path.join(__dirname, '/../../../assets/sidecar/bunny_1sec.mp4'));
      const expected = require(path.join(__dirname, '/../../../assets/sidecar/bunny_1sec.json'));
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });

    it('should retrieve one keyword from sidecar file for video', async () => {
      const data = await MetadataLoader.loadVideoMetadata(path.join(__dirname, '/../../../assets/sidecar/bunny_1sec_v3.mp4'));
      const expected = require(path.join(__dirname, '/../../../assets/sidecar/bunny_1sec_v3.json'));
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });

    it('should load sidecar file with file extension for photo', async () => {
      const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/sidecar/no_metadata.jpg'));
      const expected = require(path.join(__dirname, '/../../../assets/sidecar/no_metadata.json'));
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });

    it('should load sidecar file without file extension for photo', async () => {
      const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/sidecar/no_metadata_v2.jpg'));
      const expected = require(path.join(__dirname, '/../../../assets/sidecar/no_metadata_v2.json'));
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });

    it('should retrieve both keywords from sidecar file for photo', async () => {
      const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/sidecar/no_metadata.jpg'));
      const expected = require(path.join(__dirname, '/../../../assets/sidecar/no_metadata.json'));
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });

    it('should retrieve one keyword from sidecar file for photo', async () => {
      const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/sidecar/no_metadata_v3.jpg'));
      const expected = require(path.join(__dirname, '/../../../assets/sidecar/no_metadata_v3.json'));
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });

    it('should read keywords from photo without sidecar file', async () => {
      const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/sidecar/metadata.jpg'));
      const expected = require(path.join(__dirname, '/../../../assets/sidecar/metadata.json'));
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });

    it('should merge keywords from photo with keywords from sidecar', async () => {
      const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/sidecar/metadata_v2.jpg'));
      const expected = require(path.join(__dirname, '/../../../assets/sidecar/metadata_v2.json')); //"metadata_v2.jpg" is identical to "metadata.jpg" and "metadata_v2.xmp" contains 2 different keywords
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });

    it('should load faces with right orientation', async () => {

      // see https://github.com/bpatrik/pigallery2/issues/979
      for (const i of [3, 6, 8]) {
        const embedded = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, `/../../../assets/sidecar/orientation/photo.${i}.embedded.jpg`));
        const sidecar = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, `/../../../assets/sidecar/orientation/photo.${i}.embedded_sidecar.jpg`));
        delete (embedded as {fileSize?: unknown}).fileSize;
        delete (sidecar as {fileSize?: unknown}).fileSize;
        delete (embedded as {creationDate?: unknown}).creationDate;
        delete (sidecar as {creationDate?: unknown}).creationDate;
        expect(Utils.clone(embedded)).to.be.deep.equal(Utils.clone(sidecar), `processing: photo.${i}.embedded.jpg`);
      }
    });

    describe('should load metadata from sidecar files', () => {
      const root = path.join(__dirname, '/../../../assets/sidecar');
      const files = fs.readdirSync(root);
      for (const item of files) {
        const fullFilePath = path.join(root, item);
        if (PhotoProcessing.isPhoto(fullFilePath)) {
          it(item, async () => {
            const data = await MetadataLoader.loadPhotoMetadata(fullFilePath);
            const expected = require(fullFilePath.split('.').slice(0, -1).join('.') + '.json');
            expect(Utils.clone(data)).to.be.deep.equal(expected);
          });
        } else if (VideoProcessing.isVideo(fullFilePath)) {
          it(item, async () => {
            const data = await MetadataLoader.loadVideoMetadata(fullFilePath);
            const expected = require(fullFilePath.split('.').slice(0, -1).join('.') + '.json');
            expect(Utils.clone(data)).to.be.deep.equal(expected);
          });
        }
      }
    });
  });

  describe('should load jpg with proper height and orientation', () => {
    it('jpg 1', async () => {
      const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/orientation/broken_orientation_exif.jpg'));
      const expected = require(path.join(__dirname, '/../../../assets/orientation/broken_orientation_exif.json'));
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });
    it('jpg 2', async () => {
      const data = await MetadataLoader.loadPhotoMetadata(
        path.join(__dirname, '/../../../assets/orientation/broken_orientation_exif2.jpg'));
      const expected = require(path.join(__dirname, '/../../../assets/orientation/broken_orientation_exif2.json'));
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });
  });
  it('should respect heic orientation', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/orientation/IMG_0307.HEIC'));
    const expected = require(path.join(__dirname, '/../../../assets/orientation/IMG_0307.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });
  it('should load wild-1-small image with CreateDate from 2015, but no DateTimeOriginal', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/wild-1-small.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/wild-1-small.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });
  it('should load wild-2-small image with xmp-CreateDate from 2015 and negative offset', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/wild-2-small.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/wild-2-small.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  describe('should load jpg with edge case exif data', () => {
    const root = path.join(__dirname, '/../../../assets/edge_case_exif_data');
    const files = fs.readdirSync(root);
    for (const item of files) {
      const fullFilePath = path.join(root, item);
      if (PhotoProcessing.isPhoto(fullFilePath)) {
        it(item, async () => {
          const data = await MetadataLoader.loadPhotoMetadata(fullFilePath);
          const expected = require(fullFilePath.split('.').slice(0, -1).join('.') + '.json');

          if (expected.creationDate == 'fileModificationTime') {
            await getFileModificationTime(fullFilePath).then((modificationTime: any) => {
              if (modificationTime) {
                expected.creationDate = new Date(modificationTime).getTime();
              } else {
                expected.creationDate = 0;
              }
            });
          }
          if (expected.skip) {
            expected.skip.forEach((s: string) => {
              delete (data as any)[s];
              delete expected[s];
            });
            delete expected.skip;
          }
          expect(Utils.clone(data)).to.be.deep.equal(expected);
        });
      }

    }

  });

  // TODO: deprecated tests. We do not save orientation anymore.
  describe('should read orientation', () => {
    for (let i = 0; i <= 8; ++i) {
      it('Landscape ' + i, async () => {
        const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/orientation/Landscape_' + i + '.jpg'));
        const expected = require(path.join(__dirname, '/../../../assets/orientation/Landscape.json'));
        delete (data as {fileSize?: unknown}).fileSize;
        delete (data as {creationDate?: unknown}).creationDate;
        delete data.creationDateOffset;
        expect(Utils.clone(data)).to.be.deep.equal(expected);
      });
      it('Portrait ' + i, async () => {
        const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/orientation/Portrait_' + i + '.jpg'));
        const expected = require(path.join(__dirname, '/../../../assets/orientation/Portrait.json'));
        delete (data as {fileSize?: unknown}).fileSize;
        delete (data as {creationDate?: unknown}).creationDate;
        delete data.creationDateOffset;
        expect(Utils.clone(data)).to.be.deep.equal(expected);
      });
    }
  });


  it('should load jpg edited with exiftool', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/exiftool.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/exiftool.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should load jpg with provided ImageWidth but missing imageSize', async () => {
    const data = await MetadataLoader.loadPhotoMetadata(path.join(__dirname, '/../../../assets/imageSizeError.jpg'));
    const expected = require(path.join(__dirname, '/../../../assets/imageSizeError.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });


  it('should load mp4', async () => {
    const data = await MetadataLoader.loadVideoMetadata(path.join(__dirname, '/../../../assets/video.mp4'));
    const expected = require(path.join(__dirname, '/../../../assets/video.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should respect mp4 rotate transformation', async () => {
    const data = await MetadataLoader.loadVideoMetadata(path.join(__dirname, '/../../../assets/video_rotate.mp4'));
    const expected = require(path.join(__dirname, '/../../../assets/video_rotate.json'));
    delete (data as {duration?: unknown}).duration;
    delete expected.duration;
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should load mkv', async () => {
    const data = await MetadataLoader.loadVideoMetadata(path.join(__dirname, '/../../../assets/video_mkv.mkv'));
    const expected = require(path.join(__dirname, '/../../../assets/video_mkv.json'));
    expect(Utils.clone(data)).to.be.deep.equal(expected);
  });

  it('should load GPS from the embedded XMP of an mp4', async () => {
    // see https://github.com/bpatrik/pigallery2/issues/1260
    // no test asset has GPS in its embedded XMP, so append the standard top-level XMP uuid box
    // (the one exiftool writes) to a copy of video.mp4
    const xmp = Buffer.from('<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
      '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/"' +
      ' exif:GPSLatitude="47,29.3N" exif:GPSLongitude="19,2.2E"/>' +
      '</rdf:RDF></x:xmpmeta>', 'utf8');
    const uuidBox = Buffer.concat([
      Buffer.alloc(4), // box size, filled below
      Buffer.from('uuid'),
      Buffer.from('be7acfcb97a942e89c71999491e3afac', 'hex'), // XMP box uuid
      xmp,
    ]);
    uuidBox.writeUInt32BE(uuidBox.length, 0);
    const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'pg2-xmp-'));
    try {
      const videoPath = path.join(tmpDir, 'video_xmp_gps.mp4');
      await fs.promises.writeFile(videoPath, Buffer.concat(
        [await fs.promises.readFile(path.join(__dirname, '/../../../assets/video.mp4')), uuidBox]));

      const data = await MetadataLoader.loadVideoMetadata(videoPath);
      expect(data.positionData).to.be.deep.equal({
        GPSData: {latitude: 47.488333, longitude: 19.036667},
      });
    } finally {
      await fs.promises.rm(tmpDir, {recursive: true, force: true});
    }
  });

  it('should load GPS from the QuickTime location tag of a mov', async () => {
    // phones store the position of a video in this tag, not in XMP
    const data = await MetadataLoader.loadVideoMetadata(path.join(__dirname, '/../../../assets/live_photo/IMG_7943_HEVC.MOV'));
    expect(data.positionData).to.be.deep.equal({
      GPSData: {latitude: 49.1989, longitude: 16.6071},
    });
  });

  describe('ffprobe runs', () => {
    // starting ffprobe is the expensive part of reading a video, so one run per file has to be enough
    const dir = path.join(TestHelper.TMP_DIR, 'metadata_ffprobe_runs');
    const originalProbe = FFmpeg.probe;
    let probeArgs: string[][];

    beforeEach(() => {
      fs.mkdirSync(dir, {recursive: true});
      probeArgs = [];
      FFmpeg.probe = (file: string, extraArgs: string[] = []): ReturnType<typeof originalProbe> => {
        probeArgs.push(extraArgs);
        return originalProbe.call(FFmpeg, file, extraArgs);
      };
    });

    afterEach(() => {
      FFmpeg.probe = originalProbe;
      fs.rmSync(dir, {recursive: true, force: true});
    });

    it('should probe an mp4 once', async () => {
      await MetadataLoader.loadVideoMetadata(path.join(__dirname, '/../../../assets/video.mp4'));
      expect(probeArgs).to.be.deep.equal([['-export_xmp', '1']]);
    });

    it('should fall back to a plain probe when ffprobe rejects export_xmp', async () => {
      // ffprobe 4.0.2 (ffprobe-static) fails on the flag for anything but mov/mp4, current versions only warn.
      // A matroska file with an mp4 name gets the flag and needs the second probe there.
      const file = path.join(dir, 'video_mkv.mp4');
      fs.copyFileSync(path.join(__dirname, '/../../../assets/video_mkv.mkv'), file);
      const data = await MetadataLoader.loadVideoMetadata(file);
      const expected = require(path.join(__dirname, '/../../../assets/video_mkv.json'));
      expect(probeArgs[0]).to.be.deep.equal(['-export_xmp', '1']);
      expect(Utils.clone(data)).to.be.deep.equal(expected);
    });

    it('should load GPS from the plain location tag', async () => {
      // the tag that e.g. Android videos have; no test asset has it, so the probe result is stubbed
      FFmpeg.probe = async (): ReturnType<typeof originalProbe> =>
        ({streams: [], format: {tags: {location: '+47.4883+019.0366/'}}});
      const data = await MetadataLoader.loadVideoMetadata(path.join(__dirname, '/../../../assets/video.mp4'));
      expect(data.positionData).to.be.deep.equal({
        GPSData: {latitude: 47.4883, longitude: 19.0366},
      });
    });
  });



  describe('should load metadata from files with times and coordinates in different parts of the world', () => {
    const root = path.join(__dirname, '/../../../assets/4MinsAroundTheWorld');
    const files = fs.readdirSync(root);
    for (const item of files) {
      const fullFilePath = path.join(root, item);
      if (PhotoProcessing.isPhoto(fullFilePath)) {
        it(item, async () => {
          const data = await MetadataLoader.loadPhotoMetadata(fullFilePath);
          const expected = require(fullFilePath.split('.').slice(0, -1).join('.') + '.json');
          expect(Utils.clone(data)).to.be.deep.equal(expected);
        });
      } else if (VideoProcessing.isVideo(fullFilePath)) {
        it(item, async () => {
          const data = await MetadataLoader.loadVideoMetadata(fullFilePath);
          const expected = require(fullFilePath.split('.').slice(0, -1).join('.') + '.json');
          expect(Utils.clone(data)).to.be.deep.equal(expected);
        });
      }
    }
  });

  describe('video timezone offset', () => {
    const root = path.join(__dirname, '/../../../assets/video_timezone');
    const load = (file: string) => MetadataLoader.loadVideoMetadata(path.join(root, file));

    it('should prefer com.apple.quicktime.creationdate over a different creation_time', async () => {
      // exported or copied videos get a new creation_time, creationdate keeps the capture time
      const data = await load('creationdate_differs.mov');
      expect(data.creationDate).to.equal(Date.parse('2026-03-23T15:57:19+01:00'));
      expect(data.creationDateOffset).to.equal('+01:00');
    });

    it('should prefer the XMP sidecar over com.apple.quicktime.creationdate', async () => {
      const data = await load('creationdate_sidecar.mp4');
      expect(data.creationDate).to.equal(Date.parse('2020-01-02T03:04:05+01:00'));
      expect(data.creationDateOffset).to.equal('+01:00');
    });

    it('should read a sidecar date without offset as local time of the video', async () => {
      const data = await load('utc_offset_sidecar.mp4');
      // the video is from +01:00, the sidecar says 2025-08-15T09:30:00
      expect(data.creationDate).to.equal(Date.parse('2025-08-15T09:30:00+01:00'));
      expect(data.creationDateOffset).to.equal('+01:00');
    });

    it('should use the offset of com.samsung.android.utc_offset', async () => {
      const data = await load('utc_offset.mp4');
      expect(data.creationDate).to.equal(Date.parse('2026-01-15T09:00:00Z'));
      expect(data.creationDateOffset).to.equal('+01:00');
    });
  });

  describe('Live Photo', () => {
    const livePhotoDir = path.join(__dirname, '/../../../assets/live_photo');

    before(function (this: Mocha.Context) {
      if (!fs.existsSync(livePhotoDir)) {
        this.skip();
      }
      Config.Media.LivePhoto.enabled = true;
    });

    it('should extract contentIdentifier from Live Photo MOV', async function () {
      const movPath = path.join(livePhotoDir, 'IMG_7943_HEVC.MOV');
      if (!fs.existsSync(movPath)) {
        this.skip();
      }
      const data = await MetadataLoader.loadVideoMetadata(movPath);
      expect((data as any).contentIdentifier).to.be.a('string');
      expect((data as any).contentIdentifier).to.equal('9B539AB8-A668-4FA6-9207-EB653A5E7E3C');
    });

    it('should extract contentIdentifier from Live Photo HEIC', async function () {
      const heicPath = path.join(livePhotoDir, 'IMG_7943.HEIC');
      if (!fs.existsSync(heicPath)) {
        this.skip();
      }
      const data = await MetadataLoader.loadPhotoMetadata(heicPath);
      expect((data as any).contentIdentifier).to.be.a('string');
      expect((data as any).contentIdentifier).to.equal('9B539AB8-A668-4FA6-9207-EB653A5E7E3C');
    });

    it('should not extract contentIdentifier from regular video', async () => {
      const data = await MetadataLoader.loadVideoMetadata(path.join(__dirname, '/../../../assets/video.mp4'));
      expect((data as any).contentIdentifier).to.be.undefined;
    });

    it('should extract contentIdentifier regardless of Live Photo config', async function () {
      const movPath = path.join(livePhotoDir, 'IMG_7943_HEVC.MOV');
      if (!fs.existsSync(movPath)) {
        this.skip();
      }
      Config.Media.LivePhoto.enabled = false;
      const data = await MetadataLoader.loadVideoMetadata(movPath);
      expect((data as any).contentIdentifier).to.be.a('string');
      expect((data as any).contentIdentifier).to.equal('9B539AB8-A668-4FA6-9207-EB653A5E7E3C');
      Config.Media.LivePhoto.enabled = true;
    });
  });

  describe('malformed GPS', () => {
    const mapGPS = (exif: any): any => {
      const metadata: any = {};
      (MetadataLoader as any).mapGPS(metadata, exif);
      return metadata;
    };

    it('should drop NaN coordinates', () => {
      expect(mapGPS({gps: {latitude: NaN, longitude: NaN}})).to.deep.equal({});
      expect(mapGPS({gps: {latitude: 47.5, longitude: NaN}}))
        .to.deep.equal({positionData: {GPSData: {latitude: 47.5}}});
    });

    it('should drop out of range coordinates', () => {
      expect(mapGPS({gps: {latitude: 91, longitude: 200}})).to.deep.equal({});
    });

    it('should drop unparsable xmp coordinates', () => {
      expect(mapGPS({exif: {GPSLatitude: '12,.N', GPSLongitude: [19, 2, 3]}})).to.deep.equal({});
    });

    it('should keep valid xmp coordinates', () => {
      expect(mapGPS({exif: {GPSLatitude: '47,30N', GPSLongitude: '19,3W'}}))
        .to.deep.equal({positionData: {GPSData: {latitude: 47.5, longitude: -19.05}}});
    });
  });

  const loadWithXmp = async (description: string, title: string) => {
    const xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
      `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${description}</rdf:li></rdf:Alt></dc:description>` +
      `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${title}</rdf:li></rdf:Alt></dc:title>` +
      '</rdf:Description></rdf:RDF></x:xmpmeta>';
    const jpg = await sharp({create: {width: 8, height: 8, channels: 3, background: '#000'}}).jpeg().toBuffer();
    const body = Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0'), Buffer.from(xmp)]);
    const header = Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255]);
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'pg2-xmp-'));
    const file = path.join(dir, 'a.jpg');
    await fs.promises.writeFile(file, Buffer.concat([jpg.subarray(0, 2), header, body, jpg.subarray(2)]));
    try {
      return await MetadataLoader.loadPhotoMetadata(file);
    } finally {
      await fs.promises.rm(dir, {recursive: true});
    }
  };

  it('should decode character references in XMP caption and title', async () => {
    const metadata = await loadWithXmp('line one&#xA;line two', 'Tom &amp; Jerry');
    expect(metadata.caption).to.equal('line one\nline two');
    expect(metadata.title).to.equal('Tom & Jerry');
  });

  it('should keep numeric XMP values', async () => {
    const metadata = await loadWithXmp('2024', '1999');
    expect(String(metadata.caption)).to.equal('2024');
    expect(String(metadata.title)).to.equal('1999');
    expect(metadata.size).to.deep.equal({width: 8, height: 8});
  });
});
