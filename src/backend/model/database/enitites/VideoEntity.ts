import {ChildEntity, Column} from 'typeorm';
import {MediaEntity, MediaMetadataEntity} from './MediaEntity';
import {VideoDTO, VideoMetadata,} from '../../../../common/entities/VideoDTO';

/**
 * No columns of its own: photos and videos share the media table, which only gets the columns of MediaMetadataEntity.
 * The video columns (bitRate, duration, fps) are declared there.
 */
export class VideoMetadataEntity
    extends MediaMetadataEntity
    implements VideoMetadata {
}

@ChildEntity()
export class VideoEntity extends MediaEntity implements VideoDTO {
  @Column(() => VideoMetadataEntity)
  override metadata!: VideoMetadataEntity;
}
