import {Utils} from '../../../common/Utils';
import {PhotoMetadata} from '../../../common/entities/PhotoDTO';
import {VideoMetadata} from '../../../common/entities/VideoDTO';
import {DateTags} from './MetadataCreationDate';

interface GPSClock {
  GPSDateStamp?: string;
  GPSTimeStamp?: (number | string)[];
}

/** The parts of exifr's output that are read by name, the date tags are read by their path (see DateTags). */
interface ExifData {
  exif?: { OffsetTimeOriginal?: unknown, OffsetTimeDigitized?: unknown, OffsetTime?: unknown, GPSTimeStamp?: string };
  gps?: GPSClock;
}

type VideoTags = Record<string, string> | undefined;

/**
 * Sets the creation date of photos and videos and its UTC offset.
 * Both look for the offset in the date itself (e.g. 2025-07-11T09:44:38-06:00), then in a separate offset tag.
 * Photos also have the GPS clock (UTC) to calculate it from.
 * The difference: photos (and XMP sidecars) store local time, so the offset is needed to get the instant.
 * Videos store UTC, so there the offset only tells the local time.
 */
export class MetadataTimeZone {

  /**
   * Reads the date from EXIF and XMP data: photos, and the sidecars of both photos and videos.
   * Without any date tag, the date stays as it is.
   */
  public static mapExifDate(metadata: PhotoMetadata, exif: ExifData): void {
    const [ts, tagOffset] = MetadataTimeZone.findExifDate(exif);
    if (!ts) {
      return;
    }
    //Some apps (e.g. digiKam) copy the UTC date of a video into its sidecar without an offset: it is the same instant, not local time
    const isUTCCopy = 'duration' in metadata && !tagOffset && Math.abs(MetadataTimeZone.timestampToMS(ts)! - metadata.creationDate) < 1000;
    if (isUTCCopy) {
      return;
    }
    //A sidecar date without offset is local time: use the offset that the file itself already gave
    const offset = tagOffset || metadata.creationDateOffset;
    const date = MetadataTimeZone.timestampToMS(ts, offset);
    if (date) { // NaN for an invalid date, e.g. 0000:00:00 00:00:00
      metadata.creationDate = date;
      metadata.creationDateOffset = offset;
    }
  }

  /**
   * Reads the date from the tags of ffprobe. Without any date tag, the date stays as it is (file system date).
   */
  public static mapVideoDate(metadata: VideoMetadata, streamTags: VideoTags, formatTags: VideoTags): void {
    // local capture time with offset. Exported or copied videos keep it, while their creation_time changes
    const [ts, offset] = MetadataTimeZone.splitTimestampAndOffset(formatTags?.['com.apple.quicktime.creationdate']);
    const captureDate = offset && MetadataTimeZone.timestampToMS(ts, offset);
    if (captureDate) {
      metadata.creationDate = captureDate;
      metadata.creationDateOffset = offset;
      return;
    }

    const utcDate = Date.parse(formatTags?.['creation_time'] ?? '') || Date.parse(streamTags?.['creation_time'] ?? '');
    if (!utcDate) {
      return; // the file system date is not the capture time, so it gets no offset
    }
    metadata.creationDate = utcDate;

    const utcOffset = MetadataTimeZone.parseOffset(formatTags?.['com.samsung.android.utc_offset']);
    if (utcOffset) {
      metadata.creationDateOffset = utcOffset;
    }
  }

  /**
   * Converts a UTC offset written as +HHMM or +HH:MM (e.g. -0600, +02:00) into +HH:MM.
   * Returns undefined if the value is missing, malformed or out of the valid range.
   */
  public static parseOffset(value: unknown): string | undefined {
    const match = typeof value === 'string' && value.trim().match(/^([+-])(\d{2}):?([0-5]\d)$/);
    if (!match) {
      return undefined;
    }
    return Utils.getOffsetString((match[1] === '-' ? -1 : 1) * (parseInt(match[2], 10) * 60 + parseInt(match[3], 10)));
  }

  /**
   * Splits a timestamp (e.g. 2025:07:11 09:44:38, 2025-07-11T09:44:38.123+02:00 or 2025-07-11T09:44:38-0600)
   * into the timestamp and its +HH:MM offset (undefined if it is missing or invalid).
   */
  public static splitTimestampAndOffset(timestamp: unknown): [string | undefined, string | undefined] {
    //                                                        |YYYY           MM           DD            HH         MM         SS (MS optio)||(timezone offset)  |
    const match = typeof timestamp === 'string' &&
      timestamp.trim().match(/^(\d{4}[-.: ]\d{2}[-.: ]\d{2}[-.: T]\d{2}[-.: ]\d{2}[-.: ]\d{2}(?:\.\d+)?)([+-]\d{2}:?\d{2})?$/);
    return match ? [match[1], MetadataTimeZone.parseOffset(match[2])] : [undefined, undefined];
  }

  /**
   * Finds the first date of the prioritized DateTags list, and its offset if any tag tells it.
   */
  private static findExifDate(exif: ExifData): [string | undefined, string | undefined] {
    for (let i = 0; i < DateTags.length; i++) {
      const [ts, tsOffset] = MetadataTimeZone.readDateTag(exif, DateTags[i]);
      if (!ts) {
        continue;
      }
      const offset = tsOffset ||
        MetadataTimeZone.parseOffset(exif.exif?.OffsetTimeOriginal) ||
        MetadataTimeZone.parseOffset(exif.exif?.OffsetTimeDigitized) ||
        MetadataTimeZone.parseOffset(exif.exif?.OffsetTime) ||
        MetadataTimeZone.getOffsetByGPSClock(ts, exif.exif?.GPSTimeStamp, exif.gps);
      if (offset) {
        return [ts, offset];
      }
      //still no offset: use the one of a lower priority date, if that is within 30 seconds
      const tsMS = MetadataTimeZone.timestampToMS(ts);
      for (const tag of DateTags.slice(i + 1)) {
        const [otherTs, otherOffset] = MetadataTimeZone.readDateTag(exif, tag);
        const otherMS = MetadataTimeZone.timestampToMS(otherTs);
        if (otherOffset && tsMS !== undefined && otherMS !== undefined && Math.abs(tsMS - otherMS) < 30000) {
          return [ts, otherOffset];
        }
      }
      return [ts, undefined];
    }
    return [undefined, undefined];
  }

  private static readDateTag(exif: ExifData, [mainPath, extraPath, extraType]: typeof DateTags[number]): [string | undefined, string | undefined] {
    // e.g. 'xmp.CreateDate' reads exif.xmp?.CreateDate
    const getValue = (tagPath: string | undefined): unknown =>
      tagPath?.split('.').reduce<unknown>((obj, key) => (obj as Record<string, unknown> | undefined)?.[key], exif);

    const value = getValue(mainPath);
    if (!value) {
      return [undefined, undefined];
    }
    if (extraType === 'T') { //date only in main tag, time in the extra tag
      return MetadataTimeZone.splitTimestampAndOffset(MetadataTimeZone.toIsoTimestampString(value, getValue(extraPath)));
    }
    const [ts, offset] = MetadataTimeZone.splitTimestampAndOffset(value);
    return [ts, offset || (extraType === 'O' ? MetadataTimeZone.parseOffset(getValue(extraPath)) : undefined)];
  }

  /**
   * Calculates the offset from the difference of the local time and the GPS clock (always UTC).
   */
  private static getOffsetByGPSClock(timestamp: string, gpsTimeStamp: string | undefined, gps?: GPSClock): string | undefined {
    let utcTimestamp = gpsTimeStamp;
    if (!utcTimestamp && gps?.GPSDateStamp && gps.GPSTimeStamp) {
      utcTimestamp = gps.GPSDateStamp.replaceAll(':', '-') + ' ' + gps.GPSTimeStamp.map((num) => Utils.zeroPrefix(num, 2)).join(':');
    }
    if (!utcTimestamp) {
      return undefined;
    }
    //to calculate the difference correctly, we have to work with the same offset
    return Utils.getOffsetString(Math.round(
      (MetadataTimeZone.timestampToMS(timestamp, '+00:00')! - MetadataTimeZone.timestampToMS(utcTimestamp, '+00:00')!) / 1000 / 60)); // both are set
  }

  /**
   * Joins an IPTC date (YYYYMMDD) and time (hhmmss, optionally with +hhmm offset).
   */
  private static toIsoTimestampString(YYYYMMDD: unknown, hhmmss: unknown): string | undefined {
    const date = typeof YYYYMMDD === 'string' && YYYYMMDD.match(/^(\d{4})(\d{2})(\d{2})$/);
    const time = typeof hhmmss === 'string' && hhmmss.match(/^(\d{2})(\d{2})(\d{2})([+-]\d{4})?(?:[+-]\d{2})?$/); // an offset without minutes is ignored
    if (!date || !time) {
      return undefined;
    }
    return `${date[1]}-${date[2]}-${date[3]}T${time[1]}:${time[2]}:${time[3]}${time[4] ?? ''}`;
  }

  /** Converts a timestamp into milliseconds. Without its own offset it is read with the given one (default: UTC). */
  private static timestampToMS(timestamp: string | undefined, offset?: string): number | undefined {
    if (!timestamp) {
      return undefined;
    }
    //replace : with - in the yyyy-mm-dd part of the timestamp.
    let formattedTimestamp = timestamp.substring(0, 9).replaceAll(':', '-') + timestamp.substring(9, timestamp.length);
    if (formattedTimestamp.indexOf('Z') > 0) { //replace Z (and what comes after the Z) with offset
      formattedTimestamp = formattedTimestamp.substring(0, formattedTimestamp.indexOf('Z')) + (offset ? offset : '+00:00');
    } else if (formattedTimestamp.indexOf('+') > 0 || timestamp.substring(9, timestamp.length).indexOf('-') > 0) { //don't do anything
    } else { //add offset
      formattedTimestamp = formattedTimestamp + (offset ? offset : '+00:00');
    }
    //parse into MS and return
    return Date.parse(formattedTimestamp);
  }
}
