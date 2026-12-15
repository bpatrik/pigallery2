import {ParentDirectoryDTO} from '../../../../common/entities/DirectoryDTO';
import {MediaEntity} from '../../database/enitites/MediaEntity';
import {SQLConnection} from '../../database/SQLConnection';

/**
 * The input step of `IndexingManager.directoryIndexed`: sets the ids of the saved media on the scanned ones (one query per folder).
 */
export const addMediaIds = async ([scannedDirectory]: [ParentDirectoryDTO]): Promise<void> => {
  const connection = await SQLConnection.getConnection();
  const rows = await connection.getRepository(MediaEntity).createQueryBuilder('media')
    .innerJoin('media.directory', 'directory')
    .select(['media.id', 'media.name'])
    .where('directory.path = :path AND directory.name = :name', {path: scannedDirectory.path, name: scannedDirectory.name})
    .getMany();
  const ids = new Map(rows.map(m => [m.name, m.id]));
  for (const m of scannedDirectory.media) {
    m.id = ids.get(m.name) as number; // every scanned media was just saved
  }
};
