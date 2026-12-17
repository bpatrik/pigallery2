import {expect} from 'chai';
import {MetadataTimeZone} from '../../../../../src/backend/model/fileaccess/MetadataTimeZone';
import {VideoMetadata} from '../../../../../src/common/entities/VideoDTO';
import {PhotoMetadata} from '../../../../../src/common/entities/PhotoDTO';
import {TestHelper} from '../../../../TestHelper';

declare const before: any;

describe('MetadataTimeZone', () => {
  before(TestHelper.resetConfig);

  const utc = Date.parse('2025-08-15T06:00:00Z');

  /** @param isUTC true if the video has a creation_time, false if date is the file system date */
  const getVideoDate = (tags: Record<string, string> | undefined, date: number, isUTC: boolean): Partial<VideoMetadata> => {
    const metadata = {creationDate: isUTC ? 1 : date} as VideoMetadata;
    MetadataTimeZone.mapVideoDate(metadata, isUTC ? {creation_time: new Date(date).toISOString()} : undefined, tags);
    return metadata;
  };

  describe('mapVideoDate', () => {
    it('should return the date unchanged without tags', () => {
      expect(getVideoDate(undefined, utc, true)).to.deep.equal({creationDate: utc});
      expect(getVideoDate({}, utc, true)).to.deep.equal({creationDate: utc});
    });

    it('should use com.apple.quicktime.creationdate first', () => {
      expect(getVideoDate({
        'com.apple.quicktime.creationdate': '2025-08-15T15:00:00+0900',
        'com.samsung.android.utc_offset': '+0100'
      }, utc, true)).to.deep.equal({creationDate: utc, creationDateOffset: '+09:00'});
    });

    it('should use com.apple.quicktime.creationdate also for the file system date', () => {
      expect(getVideoDate({'com.apple.quicktime.creationdate': '2025-08-15T15:00:00+0900'}, 1, false))
        .to.deep.equal({creationDate: utc, creationDateOffset: '+09:00'});
    });

    it('should skip com.apple.quicktime.creationdate if it is invalid or has no offset', () => {
      for (const creationdate of ['2025-08-15T08:00:00', '2025-13-45T99:16:03+0100']) {
        expect(getVideoDate({'com.apple.quicktime.creationdate': creationdate, 'com.samsung.android.utc_offset': '+0200'}, utc, true), creationdate)
          .to.deep.equal({creationDate: utc, creationDateOffset: '+02:00'});
      }
    });

    it('should use com.samsung.android.utc_offset second', () => {
      expect(getVideoDate({
        'com.samsung.android.utc_offset': '+0900'
      }, utc, true)).to.deep.equal({creationDate: utc, creationDateOffset: '+09:00'});
    });

    it('should only add an offset to a UTC date', () => {
      expect(getVideoDate({'com.samsung.android.utc_offset': '+0100'}, utc, false))
        .to.deep.equal({creationDate: utc});
    });
  });

  describe('mapExifDate', () => {
    const getPhotoDate = (exif: Record<string, unknown>, metadata: Partial<PhotoMetadata> = {}): Partial<PhotoMetadata> => {
      const m = {creationDate: 1, ...metadata} as PhotoMetadata;
      MetadataTimeZone.mapExifDate(m, exif);
      return {creationDate: m.creationDate, creationDateOffset: m.creationDateOffset};
    };

    it('should use the offset tag', () => {
      expect(getPhotoDate({exif: {DateTimeOriginal: '2025:08:15 15:00:00', OffsetTimeOriginal: '+09:00'}}))
        .to.deep.equal({creationDate: utc, creationDateOffset: '+09:00'});
    });

    it('should use the GPS clock if there is no offset tag', () => {
      expect(getPhotoDate({
        exif: {DateTimeOriginal: '2025:08:15 15:00:00'},
        gps: {GPSDateStamp: '2025:08:15', GPSTimeStamp: [6, 0, 0]}
      })).to.deep.equal({creationDate: utc, creationDateOffset: '+09:00'});
    });

    it('should keep the offset of the file for a sidecar date without offset', () => {
      expect(getPhotoDate({xmp: {CreateDate: '2025-08-15T15:00:00'}}, {creationDateOffset: '+09:00'}))
        .to.deep.equal({creationDate: utc, creationDateOffset: '+09:00'});
    });

    it('should not shift the UTC date of a video that its sidecar repeats without offset', () => {
      const sidecar = {xmp: {CreateDate: '2025-08-15T06:00:00'}};
      const video = {duration: 1000, creationDate: utc} as Partial<PhotoMetadata>;
      expect(getPhotoDate(sidecar, {...video, creationDateOffset: '+09:00'})).to.deep.equal({creationDate: utc, creationDateOffset: '+09:00'});
      expect(getPhotoDate(sidecar, video)).to.deep.equal({creationDate: utc, creationDateOffset: undefined});
    });

    it('should read the date as UTC if there is no offset', () => {
      expect(getPhotoDate({exif: {DateTimeOriginal: '2025:08:15 06:00:00'}})).to.deep.equal({creationDate: utc, creationDateOffset: undefined});
    });

    it('should keep the file system date if there is no valid date', () => {
      for (const exif of [{}, {DateTimeOriginal: '0000:00:00 00:00:00', OffsetTimeOriginal: '+02:00'}]) {
        expect(getPhotoDate({exif})).to.deep.equal({creationDate: 1, creationDateOffset: undefined});
      }
    });

    it('should read the IPTC date and time', () => {
      expect(getPhotoDate({iptc: {DateCreated: '20250815', TimeCreated: '150000+0900'}})).to.deep.equal({creationDate: utc, creationDateOffset: '+09:00'});
      expect(getPhotoDate({iptc: {DateCreated: '20250815', TimeCreated: '060000'}})).to.deep.equal({creationDate: utc, creationDateOffset: undefined});
    });
  });

  describe('parseOffset', () => {
    const cases: [unknown, string | undefined][] = [
      ['+01:00', '+01:00'], ['-0930', '-09:30'], ['+1500', undefined], ['0100', undefined], [undefined, undefined],
    ];
    for (const [input, expected] of cases) {
      it(String(JSON.stringify(input)), () => {
        expect(MetadataTimeZone.parseOffset(input)).to.equal(expected);
      });
    }
  });

  describe('splitTimestampAndOffset', () => {
    const cases: [unknown, [string | undefined, string | undefined]][] = [
      ['2025-07-11T09:44:38-0600', ['2025-07-11T09:44:38', '-06:00']],
      ['2025-07-11T09:44:38.123+02:00', ['2025-07-11T09:44:38.123', '+02:00']],
      ['2025:07:11 09:44:38', ['2025:07:11 09:44:38', undefined]], // EXIF
      ['2025-07-11T09:44:38+1500', ['2025-07-11T09:44:38', undefined]],
      ['garbage', [undefined, undefined]],
    ];
    for (const [input, expected] of cases) {
      it(String(JSON.stringify(input)), () => {
        expect(MetadataTimeZone.splitTimestampAndOffset(input)).to.deep.equal(expected);
      });
    }
  });
});
