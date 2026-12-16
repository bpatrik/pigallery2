import {DirectoryPathDTO} from './DirectoryDTO';
import {PhotoMetadata} from './PhotoDTO';
import {FileDTO} from './FileDTO';
import {SupportedFormats} from '../SupportedFormats';
import {Utils} from '../Utils';

export interface VideoProperties {
  size: MediaDimension;
  fileSize: number;
  duration: number;
  fps: number | null;
  bitRate: number | null;
}

export interface LiveVideoInfo extends VideoProperties {
  name: string;
}

export interface MediaDTO extends FileDTO {
  id: number;
  name: string;
  directory: DirectoryPathDTO;
  metadata: MediaMetadata;
  missingThumbnails?: number;
  liveVideoPath?: string;
  liveVideoInfo?: LiveVideoInfo;
  /**
   * How well the media matches the search, from 0 to 1 (the best match). Only extensions set it (SearchManager.search event).
   */
  relevance?: number;
}

export type RatingTypes = 0 | 1 | 2 | 3 | 4 | 5;

export interface MediaMetadata {
  size: MediaDimension;
  creationDate: number;
  fileSize: number;
  creationDateOffset?: string;
  keywords?: string[];
  rating?: RatingTypes;
  title?: string;
  caption?: string;
  contentIdentifier?: string;
}

export interface MediaDimension {
  width: number;
  height: number;
}

export const MediaDTOUtils = {
  hasPositionData: (media: MediaDTO): boolean => {
    // only photos have position data; PhotoMetadata adds it as optional
    const metadata: PhotoMetadata = media.metadata;
    const positionData = metadata.positionData;
    return (
        !!positionData &&
        !!(
            positionData.city ||
            positionData.state ||
            positionData.country ||
            (positionData.GPSData &&
                positionData.GPSData.latitude &&
                positionData.GPSData.longitude)
        )
    );
  },
  isPhoto: (media: FileDTO): boolean => {
    return !MediaDTOUtils.isVideo(media);
  },

  isVideo: (media: FileDTO): boolean => {
    const lower = media.name.toLowerCase();
    for (const ext of SupportedFormats.WithDots.Videos) {
      if (lower.endsWith(ext)) {
        return true;
      }
    }
    return false;
  },

  isVideoPath: (path: string): boolean => {
    const lower = path.toLowerCase();
    for (const ext of SupportedFormats.WithDots.Videos) {
      if (lower.endsWith(ext)) {
        return true;
      }
    }
    return false;
  },

  isVideoTranscodingNeeded: (media: FileDTO): boolean => {
    const lower = media.name.toLowerCase();
    for (const ext of SupportedFormats.WithDots.TranscodeNeed.Videos) {
      if (lower.endsWith(ext)) {
        return true;
      }
    }
    return false;
  },

  calcAspectRatio: (photo: MediaDTO): number => {
    return (photo.metadata.size.width / photo.metadata.size.height) || 1; // NaN should be treated as a square photo
  },

  equals: (a: MediaDTO, b: MediaDTO): boolean => {
    return a.directory.path === b.directory.path &&
        a.directory.name === b.directory.name &&
        a.name === b.name;
  },
  createdThisYear(media: MediaDTO): boolean {
    return (
      new Date().getFullYear() ===
      Utils.getUTCFullYear(media.metadata.creationDate, media.metadata.creationDateOffset)
    );
  }
};
