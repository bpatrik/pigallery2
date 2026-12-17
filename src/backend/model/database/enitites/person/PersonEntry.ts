import {Column, Entity, Index, OneToMany, OneToOne, PrimaryGeneratedColumn, Unique,} from 'typeorm';
import {PersonJunctionTable} from './PersonJunctionTable';
import {columnCharsetCS} from '../EntityUtils';
import {PersonDTO} from '../../../../../common/entities/PersonDTO';
import {ProjectedPersonCacheEntity} from './ProjectedPersonCacheEntity';

@Entity()
@Unique(['name'])
export class PersonEntry implements PersonDTO {
  @Index()
  @PrimaryGeneratedColumn({unsigned: true})
  id!: number;

  @Column(columnCharsetCS)
  name!: string;

  @Column({default: false})
  isFavourite!: boolean;

  @OneToMany(() => PersonJunctionTable, (junctionTable) => junctionTable.person)
  public faces!: PersonJunctionTable[];


  @OneToOne(() => ProjectedPersonCacheEntity, (ppc) => ppc.person)
  public cache!: ProjectedPersonCacheEntity;

  // not stored in the DB: ThumbnailGeneratorMWs sets these for the client, see PersonDTO
  missingThumbnail?: boolean; // the face thumbnail is not generated yet
  noThumbnail?: boolean; // there is no photo with a face region to cut a thumbnail from
}
