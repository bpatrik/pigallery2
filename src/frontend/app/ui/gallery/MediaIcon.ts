import {Utils} from '../../../../common/Utils';
import {Config} from '../../../../common/config/public/Config';
import {MediaDTO} from '../../../../common/entities/MediaDTO';
import {ContentWrapperUtils} from '../../../../common/entities/ContentWrapper';
import {DeviceHelper} from '../../model/device.helper';

export class MediaIcon {
  protected static readonly ThumbnailMap =
    Config.Media.Photo.generateThumbnailMap();
  static readonly sortedThumbnailSizes =
    Config.Media.Photo.thumbnailSizes.sort((a, b): number => a - b);
  // A thumbnail is big enough if it has this part of the needed pixels: the rest is not visible, but the next size can be a much bigger file
  // (e.g. a phone that needs 1170 px loads 1080 instead of 2160).
  private static readonly MIN_SIZE_COVERAGE = 0.9;


  protected replacementSizeCache: number | boolean | null = false;

  constructor(public media: MediaDTO) {
  }

  getExtension(): string {
    return this.media.name.substr(this.media.name.lastIndexOf('.') + 1);
  }

  iconLoaded(): void {
    if (this.media.missingThumbnails) {
      this.media.missingThumbnails -=
        MediaIcon.ThumbnailMap[Config.Media.Photo.iconSize];
    }
  }

  isIconAvailable(): boolean {
    return (
      ((this.media.missingThumbnails ?? 0) &
        MediaIcon.ThumbnailMap[Config.Media.Photo.iconSize]) ===
      0
    );
  }


  isPhotoAvailable(renderWidth: number, renderHeight: number): boolean {
    const size = this.getMediaSize(renderWidth, renderHeight);
    return (
      ((this.media.missingThumbnails ?? 0) &
        MediaIcon.ThumbnailMap[size]) === 0
    );
  }

  getReadableRelativePath(): string {
    return Utils.concatUrls(
      this.media.directory.path,
      this.media.directory.name,
      this.media.name
    );
  }

  getRelativePath(): string {
    return (
      encodeURI(
        this.getReadableRelativePath()
      )
        // do not escape all urls with encodeURIComponent because that make the URL ugly and not needed
        // do not escape before concatUrls as that would make prevent optimizations
        // .replace(new RegExp('%', 'g'), '%25') // order important
        .replace(new RegExp('#', 'g'), '%23')
        .replace(new RegExp('\\$', 'g'), '%24')
        .replace(new RegExp('\\?', 'g'), '%3F')
    );
  }

  getIconPath(): string {
    return Config.Server.getApiUrl(
      '/gallery/content/',
      this.getRelativePath(),
      'icon'
    );
  }

  getOriginalMediaPath(): string {
    return Config.Server.getApiUrl(
      '/gallery/content/',
      this.getRelativePath()
    );
  }

  /**
   * The smallest thumbnail size that looks sharp in the area, or the biggest one if none does.
   * A size is the shorter side of the thumbnail in device pixels, so it is compared to the shorter side of the area: a photo that fits into the area is never bigger than that.
   * @param renderWidth width of the area in CSS pixels
   * @param renderHeight height of the area in CSS pixels
   */
  getMediaSize(renderWidth: number, renderHeight: number): number {
    const neededSize = Math.min(renderWidth, renderHeight) * DeviceHelper.pixelRatio();
    const sizes = MediaIcon.sortedThumbnailSizes;
    return sizes.find((size): boolean => size >= neededSize * MediaIcon.MIN_SIZE_COVERAGE) ?? sizes[sizes.length - 1];
  }

  /**
   * @param renderWidth bonding box width
   * @param renderHeight bounding box height
   */
  getBestSizedMediaPath(renderWidth: number, renderHeight: number): string {
    const size = this.getMediaSize(renderWidth, renderHeight);
    return Config.Server.getApiUrl(
      '/gallery/content/',
      this.getRelativePath(),
      size.toString()
    );
  }

  /**
   * Uses the converted video if the original is not available
   */
  getBestFitVideoPath(): string {
    return Utils.concatUrls(this.getOriginalMediaPath(), '/bestFit');
  }

  equals(other: MediaDTO | MediaIcon): boolean {
    // is gridphoto
    if (other instanceof MediaIcon) {
      return ContentWrapperUtils.equalsMedia(this.media, other.media);
    }

    // is media
    if (other.directory) {
      return ContentWrapperUtils.equalsMedia(this.media, other);
    }

    return false;
  }
}
