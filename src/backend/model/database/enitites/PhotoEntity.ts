import {ChildEntity} from 'typeorm';
import {PhotoDTO, PhotoMetadata,} from '../../../../common/entities/PhotoDTO';
import {MediaEntity, MediaMetadataEntity} from './MediaEntity';

/**
 * Only the TypeScript type of a photo's metadata, no columns of its own: a column declared here would not be saved.
 * All metadata columns live in MediaMetadataEntity, see why there.
 */
export class PhotoMetadataEntity
    extends MediaMetadataEntity
    implements PhotoMetadata {
}

/**
 * A photo row of the media table (`type` = 'PhotoEntity').
 */
@ChildEntity()
export class PhotoEntity extends MediaEntity implements PhotoDTO {
  // type only: TypeORM ignores an embedded column that a child entity overrides, the columns come from MediaEntity
  declare metadata: PhotoMetadataEntity;
}
