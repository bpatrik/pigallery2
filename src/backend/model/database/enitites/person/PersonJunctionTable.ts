import {Column, Entity, Index, ManyToOne, PrimaryGeneratedColumn} from 'typeorm';
import {PersonEntry} from './PersonEntry';
import {MediaEntity} from '../MediaEntity';


/**
 * This is a junction table between media and persons
 */
@Entity()
export class PersonJunctionTable {
  @Index()
  @PrimaryGeneratedColumn({unsigned: true})
  id!: number;

  @Index()
  @ManyToOne(() => MediaEntity, (media) => media.metadata.faces, {
    onDelete: 'CASCADE',
    nullable: false,
  })
  media!: MediaEntity;

  @Index()
  @ManyToOne(() => PersonEntry, (person) => person.faces, {
    onDelete: 'CASCADE',
    nullable: false,
  })
  person!: PersonEntry;

  // a face thumbnail can be cut out of the media: it is a photo, and the face has a region on it
  @Column({default: false})
  hasThumbnail!: boolean;
}
