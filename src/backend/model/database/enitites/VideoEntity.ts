import {ChildEntity} from 'typeorm';
import {MediaEntity, MediaMetadataEntity} from './MediaEntity';
import {VideoDTO, VideoMetadata,} from '../../../../common/entities/VideoDTO';

/**
 * Only the TypeScript type of a video's metadata, no columns of its own: a column declared here would not be saved.
 * The video columns (bitRate, duration, fps) live in MediaMetadataEntity, see why there.
 */
export class VideoMetadataEntity
    extends MediaMetadataEntity
    implements VideoMetadata {
}

/**
 * A video row of the media table (`type` = 'VideoEntity').
 */
@ChildEntity()
export class VideoEntity extends MediaEntity implements VideoDTO {
  // type only: TypeORM ignores an embedded column that a child entity overrides, the columns come from MediaEntity
  declare metadata: VideoMetadataEntity;
}
