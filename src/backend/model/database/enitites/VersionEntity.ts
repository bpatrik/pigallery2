import {Column, Entity, PrimaryGeneratedColumn} from 'typeorm';

@Entity()
export class VersionEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column()
  version!: number;

  /**
   * A random id of this DB, new whenever the app creates or rebuilds it: the media ids are only valid with the same one.
   */
  @Column('varchar', {length: 36})
  dbId!: string;
}
