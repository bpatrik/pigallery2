import {ReIndexingSensitivity} from '../../../../../src/common/config/Enums';
import fs from 'node:fs';
import {Config} from '../../../../../src/common/config/private/Config';
import {SQLConnection} from '../../../../../src/backend/model/database/SQLConnection';
import {GalleryManager} from '../../../../../src/backend/model/database/GalleryManager';
import {DirectoryBaseDTO, DirectoryDTOUtils, ParentDirectoryDTO} from '../../../../../src/common/entities/DirectoryDTO';
import {TestHelper} from '../../../../TestHelper';
import {DataSource, ObjectLiteral, Repository} from 'typeorm';
import {Utils} from '../../../../../src/common/Utils';
import {MediaDTO} from '../../../../../src/common/entities/MediaDTO';
import {PhotoMetadata} from '../../../../../src/common/entities/PhotoDTO';
import {FileDTO} from '../../../../../src/common/entities/FileDTO';
import {IndexingManager} from '../../../../../src/backend/model/database/IndexingManager';
import {ObjectManagers} from '../../../../../src/backend/model/ObjectManagers';
import {DBTestHelper} from '../../../DBTestHelper';
import {SearchQueryTypes, TextSearch, TextSearchQueryMatchTypes} from '../../../../../src/common/entities/SearchQueryDTO';
import {ProjectPath} from '../../../../../src/backend/ProjectPath';
import * as path from 'node:path';
import {AlbumManager} from '../../../../../src/backend/model/database/AlbumManager';
import {SortByTypes} from '../../../../../src/common/entities/SortingMethods';
import {ClientSortingConfig} from '../../../../../src/common/config/public/ClientConfig';
import {DiskManager} from '../../../../../src/backend/model/fileaccess/DiskManager';
import {SessionContext} from '../../../../../src/backend/model/SessionContext';
import {DirectoryEntity} from '../../../../../src/backend/model/database/enitites/DirectoryEntity';
import {MediaEntity} from '../../../../../src/backend/model/database/enitites/MediaEntity';
import {VideoEntity} from '../../../../../src/backend/model/database/enitites/VideoEntity';
import {PhotoEntity} from '../../../../../src/backend/model/database/enitites/PhotoEntity';
import {FileEntity} from '../../../../../src/backend/model/database/enitites/FileEntity';
import {PersonJunctionTable} from '../../../../../src/backend/model/database/enitites/person/PersonJunctionTable';
import {PersonEntry} from '../../../../../src/backend/model/database/enitites/person/PersonEntry';
import {ProjectedDirectoryCacheEntity} from '../../../../../src/backend/model/database/enitites/ProjectedDirectoryCacheEntity';

const deepEqualInAnyOrder = require('deep-equal-in-any-order');
const chai = require('chai');

chai.use(deepEqualInAnyOrder);
const {expect} = chai;

class GalleryManagerTest extends GalleryManager {

  public override async getDirIdAndTime(connection: DataSource, directoryName: string, directoryParent: string) {
    return super.getDirIdAndTime(connection, directoryName, directoryParent);
  }

  public override async getParentDirFromId(connection: DataSource, session: SessionContext, dir: number): Promise<ParentDirectoryDTO> {
    return super.getParentDirFromId(connection, session, dir);
  }
}

class IndexingManagerTest extends IndexingManager {


  public override async queueForSave(scannedDirectory: ParentDirectoryDTO): Promise<void> {
    return super.queueForSave(scannedDirectory);
  }

  public override async saveToDB(scannedDirectory: ParentDirectoryDTO): Promise<void> {
    return await super.saveToDB(scannedDirectory);
  }
}

// to help WebStorm to handle the test cases
declare let describe: any;
declare const after: any;
declare const it: any;
const tmpDescribe = describe;
describe = DBTestHelper.describe();

describe('IndexingManager', (sqlHelper: DBTestHelper) => {
  before(TestHelper.resetConfig);
  describe = tmpDescribe;

  beforeEach(async () => {
    TestHelper.resetConfig();
    Config.AlbumCover.Sorting = [new ClientSortingConfig(SortByTypes.Rating, false)];
    await sqlHelper.initDB();
  });


  after(async () => {
      await sqlHelper.clearDB();
      TestHelper.resetConfig();
    }
  );

  const setPartial = (dir: DirectoryBaseDTO) => {
    if (!dir.cache!.cover && dir.media && dir.media.length > 0) {
      dir.cache!.cover = dir.media[0];
    }
    dir.isPartial = true;
    delete dir.directories;
    delete dir.metaFile;
    delete dir.media;
  };

  const makePreview = (m: MediaDTO) => {
    delete (m.directory as {id?: unknown} | undefined)?.id;
    delete (m as {metadata?: unknown}).metadata;
    return m;
  };


  const indexifyReturn = (dir: DirectoryBaseDTO): DirectoryBaseDTO => {
    const d = Utils.clone(dir);

    if (d.cache!.cover) {
      delete (d.cache!.cover as {metadata?: unknown}).metadata;
    }
    if (d.directories) {
      for (const subD of d.directories) {
        if (subD.cache!.cover) {
          delete (subD.cache!.cover as {metadata?: unknown}).metadata;
        }
      }
    }

    return d;
  };

  const removeIds = (dir: DirectoryBaseDTO): DirectoryBaseDTO => {
    delete (dir as {id?: unknown}).id;
    dir.media!.forEach((media: MediaDTO) => {
      delete (media as {id?: unknown}).id;
    });
    if (dir.cache) {
      delete dir.cache.id;
    }
    if (dir.cache!.cover) {
      delete (dir.cache!.cover as {id?: unknown}).id;
    }
    if (dir.cache!.directory) {
      delete (dir.cache!.directory as {id?: unknown}).id;
    }
    if (dir.metaFile) {
      if (dir.metaFile.length === 0) {
        delete dir.metaFile;
      } else {
        dir.metaFile.forEach((file: FileDTO) => {
          delete (file as {id?: unknown}).id;
        });
      }
    }
    if (dir.directories) {
      dir.directories.forEach((directory: DirectoryBaseDTO) => {
        removeIds(directory);
      });
    }

    return dir;
  };

  it('should support case sensitive file names', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    const parent = TestHelper.getRandomizedDirectoryEntry();
    const p1 = TestHelper.getRandomizedPhotoEntry(parent, 'Photo1', 2, 3);
    const p2 = TestHelper.getRandomizedPhotoEntry(parent, 'Photo2', 2, 2);
    p1.name = 'test.jpg';
    p2.name = 'Test.jpg';

    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();
    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, parent.name, parent.path))!.id);

    DirectoryDTOUtils.removeReferences(selected);

    expect(Utils.clone(Utils.removeNullOrEmptyObj(removeIds(selected))))
      .to.deep.equalInAnyOrder(Utils.removeNullOrEmptyObj(indexifyReturn(parent)));
  });


  it('should stop indexing on empty folder', async () => {
    const gm = new GalleryManagerTest();
    const session = DBTestHelper.defaultSession;

    ProjectPath.reset();
    ProjectPath.ImageFolder = path.join(__dirname, '/../../../assets');

    await ObjectManagers.getInstance().IndexingManager.indexDirectory('.');
    if (ObjectManagers.getInstance().IndexingManager.IsSavingInProgress) {
      await ObjectManagers.getInstance().IndexingManager.SavingReady;
    }

    const directoryPath = GalleryManager.parseRelativeDirPath(
      '.'
    );
    const conn = await SQLConnection.getConnection();
    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, directoryPath.name, directoryPath.parent))!.id);


    expect(selected?.media?.length)
      .to.be.greaterThan(0);
    if (!fs.existsSync(TestHelper.TMP_DIR)) {
      fs.mkdirSync(TestHelper.TMP_DIR);
    }
    const tmpDir = path.join(TestHelper.TMP_DIR, '/rnd5sdf_emptyDir');
    fs.mkdirSync(tmpDir);
    ProjectPath.ImageFolder = tmpDir;
    let notFailed = false;
    try {
      await ObjectManagers.getInstance().IndexingManager.indexDirectory('.');
      notFailed = true;
    } catch {
      // it expected to fail
    }
    if (notFailed) {
      expect(true).to.equal(false, 'indexDirectory is expected to fail');
    }

  });

  it('should index an empty folder if nothing is indexed yet', async () => {
    if (!fs.existsSync(TestHelper.TMP_DIR)) {
      fs.mkdirSync(TestHelper.TMP_DIR);
    }
    const tmpDir = path.join(TestHelper.TMP_DIR, '/rnd7kqz_emptyFreshDir');
    fs.rmSync(tmpDir, {recursive: true, force: true});
    fs.mkdirSync(tmpDir);
    ProjectPath.reset();
    ProjectPath.ImageFolder = tmpDir;
    try {
      const dir = await ObjectManagers.getInstance().IndexingManager.indexDirectory('.', true);
      expect(dir.media).to.deep.equal([]);
      expect(dir.directories).to.deep.equal([]);
    } finally {
      fs.rmSync(tmpDir, {recursive: true, force: true});
    }
  });


  it('should support case sensitive directory', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    const parent = TestHelper.getRandomizedDirectoryEntry(null, 'parent');
    const subDir1 = TestHelper.getRandomizedDirectoryEntry(parent, 'subDir');
    TestHelper.getRandomizedPhotoEntry(subDir1, 'subPhoto1', 0, 5);
    const subDir2 = TestHelper.getRandomizedDirectoryEntry(parent, 'SUBDIR');
    TestHelper.getRandomizedPhotoEntry(subDir2, 'subPhoto2', 0, 3);


    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();

    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, parent.name, parent.path))!.id);

    DirectoryDTOUtils.removeReferences(selected);
    removeIds(selected);
    setPartial(subDir1);
    setPartial(subDir2);
    expect(Utils.clone(Utils.removeNullOrEmptyObj(selected)))
      .to.deep.equalInAnyOrder(Utils.removeNullOrEmptyObj(indexifyReturn(parent)));
  });

  it('should support case sensitive directory path', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    const parent1 = TestHelper.getRandomizedDirectoryEntry(null, 'parent');
    const parent2 = TestHelper.getRandomizedDirectoryEntry(null, 'PARENT');
    const subDir1 = TestHelper.getRandomizedDirectoryEntry(parent1, 'subDir');
    TestHelper.getRandomizedPhotoEntry(subDir1, 'subPhoto1', 0);
    const subDir2 = TestHelper.getRandomizedDirectoryEntry(parent2, 'subDir2');
    TestHelper.getRandomizedPhotoEntry(subDir2, 'subPhoto2', 0);


    DirectoryDTOUtils.removeReferences(parent1);
    await im.saveToDB(Utils.clone(parent1) as ParentDirectoryDTO);
    DirectoryDTOUtils.removeReferences(parent2);
    await im.saveToDB(Utils.clone(parent2) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();
    {
      const selected = await gm.getParentDirFromId(conn, session,
        (await gm.getDirIdAndTime(conn, parent1.name, parent1.path))!.id);

      DirectoryDTOUtils.removeReferences(selected);
      removeIds(selected);
      setPartial(subDir1);
      expect(Utils.clone(Utils.removeNullOrEmptyObj(selected)))
        .to.deep.equalInAnyOrder(Utils.removeNullOrEmptyObj(indexifyReturn(parent1)));
    }
    {
      const selected = await gm.getParentDirFromId(conn, session,
        (await gm.getDirIdAndTime(conn, parent2.name, parent2.path))!.id);

      DirectoryDTOUtils.removeReferences(selected);
      removeIds(selected);
      setPartial(subDir2);
      expect(Utils.clone(Utils.removeNullOrEmptyObj(selected)))
        .to.deep.equalInAnyOrder(Utils.removeNullOrEmptyObj(indexifyReturn(parent2)));
    }
  });

  it('should support emoji in names', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    const parent = TestHelper.getRandomizedDirectoryEntry(null, 'parent dir 😀');
    const p1 = TestHelper.getRandomizedPhotoEntry(parent, 'Photo1');
    p1.name = 'test 😀.jpg';

    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();

    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, parent.name, parent.path))!.id);

    DirectoryDTOUtils.removeReferences(selected);

    expect(Utils.clone(Utils.removeNullOrEmptyObj(removeIds(selected))))
      .to.deep.equalInAnyOrder(Utils.removeNullOrEmptyObj(indexifyReturn(parent)));
  });


  it('should select cover', async () => {
    const selectDirectory = async (gmTest: GalleryManagerTest, dir: DirectoryBaseDTO): Promise<ParentDirectoryDTO> => {
      const conn = await SQLConnection.getConnection();
      const session = DBTestHelper.defaultSession;
      const selected = await gmTest.getParentDirFromId(conn, session,
        (await gmTest.getDirIdAndTime(conn, dir.name, dir.path))!.id);

      DirectoryDTOUtils.removeReferences(selected);
      removeIds(selected);
      return selected;
    };

    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();


    const parent = TestHelper.getRandomizedDirectoryEntry(null, 'parent');


    const checkParent = async () => {
      const selected = await selectDirectory(gm, parent);
      const cloned = Utils.removeNullOrEmptyObj(indexifyReturn(parent));
      if (cloned.directories) {
        cloned.directories.forEach(d => setPartial(d));
      }
      expect(Utils.clone(Utils.removeNullOrEmptyObj(selected)))
        .to.deep.equalInAnyOrder(cloned);
    };

    const saveToDBAndCheck = async (dir: DirectoryBaseDTO) => {
      DirectoryDTOUtils.removeReferences(parent);
      await im.saveToDB(Utils.clone(dir) as ParentDirectoryDTO);
      await checkParent();
      DirectoryDTOUtils.addReferences(parent);
    };

    await saveToDBAndCheck(parent);

    const subDir1 = TestHelper.getRandomizedDirectoryEntry(parent, 'subDir');
    await saveToDBAndCheck(parent);

    TestHelper.getRandomizedPhotoEntry(subDir1, 'subPhoto1', 0, 3);
    await saveToDBAndCheck(subDir1);

    const subDir2 = TestHelper.getRandomizedDirectoryEntry(parent, 'subDir2');
    await saveToDBAndCheck(parent);

    TestHelper.getRandomizedPhotoEntry(subDir2, 'subPhoto2', 0, 2);
    await saveToDBAndCheck(subDir2);

    TestHelper.getRandomizedPhotoEntry(parent, 'photo', 0, 5);
    await saveToDBAndCheck(parent);


  });


  it('should be able to save parent after child', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    const parent = TestHelper.getRandomizedDirectoryEntry(null, 'parentDir');
    TestHelper.getRandomizedPhotoEntry(parent, 'Photo1', 2, 2);

    const subDir = TestHelper.getRandomizedDirectoryEntry(null, 'subDir');
    subDir.path = DiskManager.pathFromParent(parent);
    TestHelper.getRandomizedPhotoEntry(subDir, 'subPhoto1', 0, 5);
    TestHelper.getRandomizedPhotoEntry(subDir, 'subPhoto2', 0, 3);
    Config.AlbumCover.Sorting = [new ClientSortingConfig(SortByTypes.Rating, false)];

    DirectoryDTOUtils.removeReferences(subDir);
    await im.saveToDB(Utils.clone(subDir) as ParentDirectoryDTO);

    parent.directories!.push(subDir);
    TestHelper.updateDirCache(parent);


    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();

    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, parent.name, parent.path))!.id);

    DirectoryDTOUtils.removeReferences(selected);
    removeIds(selected);
    setPartial(subDir);
    expect(Utils.clone(Utils.removeNullOrEmptyObj(selected)))
      .to.deep.equalInAnyOrder(Utils.removeNullOrEmptyObj(indexifyReturn(parent)));
  });


  it('should save root parent after child', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    const parent = TestHelper.getRandomizedDirectoryEntry(null, '.');
    TestHelper.getRandomizedPhotoEntry(parent, 'Photo1');

    const subDir = TestHelper.getRandomizedDirectoryEntry(null, 'subDir');
    subDir.path = DiskManager.pathFromParent(parent);
    const sp1 = TestHelper.getRandomizedPhotoEntry(subDir, 'subPhoto1', 0);
    sp1.metadata.rating = 5;
    const sp2 = TestHelper.getRandomizedPhotoEntry(subDir, 'subPhoto2', 0);
    sp2.metadata.rating = 3;
    Config.AlbumCover.Sorting = [new ClientSortingConfig(SortByTypes.Rating, false)];


    DirectoryDTOUtils.removeReferences(subDir);
    await im.saveToDB(Utils.clone(subDir) as ParentDirectoryDTO);

    parent.directories!.push(subDir);
    TestHelper.updateDirCache(parent);


    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();
    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, parent.name, parent.path))!.id);

    DirectoryDTOUtils.removeReferences(selected);
    removeIds(selected);
    setPartial(subDir);
    expect(Utils.clone(Utils.removeNullOrEmptyObj(selected)))
      .to.deep.equalInAnyOrder(Utils.removeNullOrEmptyObj(indexifyReturn(parent)));
  });

  it('should save parent directory', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    const parent = TestHelper.getRandomizedDirectoryEntry(null, '.');
    TestHelper.getRandomizedPhotoEntry(parent, 'Photo1', 2, 4);
    TestHelper.getRandomizedPhotoEntry(parent, 'Photo2', 2, 3);
    TestHelper.getRandomizedGPXEntry(parent, 'GPX1');
    const subDir = TestHelper.getRandomizedDirectoryEntry(parent, 'subDir');
    TestHelper.getRandomizedPhotoEntry(subDir, 'subPhoto1', 0, 5);
    TestHelper.getRandomizedPhotoEntry(subDir, 'subPhoto2', 0, 3);

    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();
    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, parent.name, parent.path))!.id);

    DirectoryDTOUtils.removeReferences(selected);
    removeIds(selected);
    setPartial(subDir);
    expect(Utils.clone(Utils.removeNullOrEmptyObj(selected)))
      .to.deep.equalInAnyOrder(Utils.removeNullOrEmptyObj(indexifyReturn(parent)), 'db content:' + (await DBTestHelper.printDB()));
  });


  it('should save photos with extreme parameters', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    const parent = TestHelper.getRandomizedDirectoryEntry();
    const p1 = TestHelper.getRandomizedPhotoEntry(parent, 'Photo1');
    const p2 = TestHelper.getRandomizedPhotoEntry(parent, 'Photo2');
    const minFloat = parseFloat((1.1 * Math.pow(10, -38)).toFixed(10));
    const maxFloat = parseFloat((3.4 * Math.pow(10, +38)).toFixed(10));
    p1.metadata.cameraData!.fStop = minFloat;
    p2.metadata.cameraData!.fStop = maxFloat;
    p1.metadata.cameraData!.exposure = minFloat;
    p2.metadata.cameraData!.exposure = maxFloat;
    p1.metadata.cameraData!.focalLength = minFloat;
    p2.metadata.cameraData!.focalLength = maxFloat;
    p1.metadata.positionData!.GPSData!.latitude = maxFloat;
    p2.metadata.positionData!.GPSData!.latitude = minFloat;
    p1.metadata.positionData!.GPSData!.longitude = maxFloat;
    p2.metadata.positionData!.GPSData!.longitude = minFloat;


    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();
    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, parent.name, parent.path))!.id);

    DirectoryDTOUtils.removeReferences(selected);
    removeIds(selected);
    expect(Utils.clone(Utils.removeNullOrEmptyObj(selected)))
      .to.deep.equalInAnyOrder(Utils.removeNullOrEmptyObj(indexifyReturn(parent)));
  });

  it('should save the fps of a video', async () => {
    const im = new IndexingManagerTest();
    const parent = TestHelper.getRandomizedDirectoryEntry();
    const video = TestHelper.getVideoEntry(parent);
    video.metadata.fps = 30;

    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();
    const saved = await conn.getRepository(VideoEntity).findOneByOrFail({name: video.name});
    expect(saved.metadata.fps).to.equal(30);
  });

  it('should save the GPS and camera numbers without rounding', async () => {
    const im = new IndexingManagerTest();
    const parent = TestHelper.getRandomizedDirectoryEntry();
    const photo = TestHelper.getPhotoEntry(parent);
    // what MetadataLoader gives: GPS rounded to 6 decimals, an exposure of 1/8000 s
    photo.metadata.positionData!.GPSData = {latitude: 37.871093, longitude: -122.25678};
    photo.metadata.cameraData = {...photo.metadata.cameraData, fStop: 1.8, exposure: 1 / 8000, focalLength: 4.15};

    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();
    const saved = await conn.getRepository(PhotoEntity).findOneByOrFail({name: photo.name});
    expect(saved.metadata.positionData.GPSData).to.deep.equal({latitude: 37.871093, longitude: -122.25678});
    expect(saved.metadata.cameraData.fStop).to.equal(1.8);
    expect(saved.metadata.cameraData.exposure).to.equal(1 / 8000);
    expect(saved.metadata.cameraData.focalLength).to.equal(4.15);
  });

  it('should skip meta files', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    const parent = TestHelper.getRandomizedDirectoryEntry();
    TestHelper.getRandomizedPhotoEntry(parent, 'Photo1', 2, 3);
    TestHelper.getRandomizedPhotoEntry(parent, 'Photo2', 2, 4);
    TestHelper.getRandomizedGPXEntry(parent, 'GPX1');
    DirectoryDTOUtils.removeReferences(parent);
    Config.MetaFile.gpx = true;
    Config.MetaFile.markdown = true;
    Config.MetaFile.pg2conf = true;
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);

    Config.MetaFile.gpx = false;
    Config.MetaFile.markdown = false;
    Config.MetaFile.pg2conf = false;
    const conn = await SQLConnection.getConnection();
    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, parent.name, parent.path))!.id);

    delete parent.metaFile;
    DirectoryDTOUtils.removeReferences(selected);
    removeIds(selected);
    expect(Utils.clone(Utils.removeNullOrEmptyObj(selected)))
      .to.deep.equalInAnyOrder(Utils.removeNullOrEmptyObj(indexifyReturn(parent)));
  });

  it('should update sub directory', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    const parent = TestHelper.getRandomizedDirectoryEntry();
    parent.name = 'parent';
    TestHelper.getRandomizedPhotoEntry(parent);
    const subDir = TestHelper.getRandomizedDirectoryEntry(parent, 'subDir');
    subDir.name = 'subDir';
    TestHelper.getRandomizedPhotoEntry(subDir, 'subPhoto1', 5, 5);

    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);

    TestHelper.getRandomizedPhotoEntry(subDir, 'subPhoto2', 2, 2);
    TestHelper.getRandomizedPhotoEntry(subDir, 'subPhoto3', 3, 3);

    DirectoryDTOUtils.removeReferences(subDir);
    await im.saveToDB(Utils.clone(subDir) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();
    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, subDir.name, subDir.path))!.id);

    // subDir.isPartial = true;
    //  delete subDir.directories;
    DirectoryDTOUtils.removeReferences(selected);
    delete (subDir as {parent?: unknown}).parent;
    delete subDir.metaFile;
    removeIds(selected);
    // selected.directories[0].parent = selected;
    expect(Utils.clone(Utils.removeNullOrEmptyObj(selected)))
      .to.deep.equalInAnyOrder(Utils.removeNullOrEmptyObj(indexifyReturn(subDir)));
  });

  it('should remove everything under a removed sub directory', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;
    Config.MetaFile.gpx = true;

    const parent = TestHelper.getRandomizedDirectoryEntry(null, 'Szülő');
    const photo1 = TestHelper.getRandomizedPhotoEntry(parent, 'Photo1', 1);
    const subDir = TestHelper.getRandomizedDirectoryEntry(parent, 'Árvíztűrő');
    TestHelper.getRandomizedPhotoEntry(subDir, 'subPhoto1', 2);
    TestHelper.getRandomizedGPXEntry(subDir, 'GPX1');
    const subSubDir = TestHelper.getRandomizedDirectoryEntry(subDir, 'tükörfúrógép');
    TestHelper.getRandomizedPhotoEntry(subSubDir, 'subSubPhoto1', 2);
    DirectoryDTOUtils.removeReferences(parent);

    const fullParent = Utils.clone(parent) as ParentDirectoryDTO;
    const fullSubDir = Utils.clone(subDir) as ParentDirectoryDTO;
    await im.saveToDB(Utils.clone(fullParent));
    await im.saveToDB(fullSubDir);
    await im.saveToDB(Utils.clone(subSubDir) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();
    // builds the projected directory caches
    for (const d of [parent, subDir, subSubDir]) {
      await gm.getParentDirFromId(conn, session, (await gm.getDirIdAndTime(conn, d.name, d.path))!.id);
    }
    const count = async (e: any) => conn.getRepository(e).count();
    expect(await count(DirectoryEntity)).to.equal(3);
    expect(await count(MediaEntity)).to.equal(3);
    expect(await count(FileEntity)).to.equal(1);
    expect(await count(PersonJunctionTable)).to.equal(5);
    expect(await count(ProjectedDirectoryCacheEntity)).to.equal(3);
    const personCount = await count(PersonEntry);

    // the sub directory is gone from the disk
    fullParent.directories = [];
    await im.saveToDB(fullParent);

    expect((await conn.getRepository(DirectoryEntity).find()).map(d => d.name)).to.deep.equal([parent.name]);
    expect((await conn.getRepository(MediaEntity).find()).map(m => m.name)).to.deep.equal([photo1.name]);
    expect(await count(FileEntity)).to.equal(0);
    expect(await count(PersonJunctionTable)).to.equal(1);
    expect((await conn.getRepository(ProjectedDirectoryCacheEntity).createQueryBuilder('c')
      .leftJoinAndSelect('c.directory', 'd').getMany()).map(c => c.directory.name)).to.deep.equal([parent.name]);
    // persons are kept (their counts are recalculated on the next listing)
    expect(await count(PersonEntry)).to.equal(personCount);
  });

  it('should remove the faces of a removed photo and the cover pointing to it', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    const parent = TestHelper.getRandomizedDirectoryEntry(null, 'Szülő');
    const photo1 = TestHelper.getRandomizedPhotoEntry(parent, 'Photo1', 1, 1);
    const photo2 = TestHelper.getRandomizedPhotoEntry(parent, 'Photo2', 2, 5);
    DirectoryDTOUtils.removeReferences(parent);
    const full = Utils.clone(parent) as ParentDirectoryDTO;
    await im.saveToDB(Utils.clone(full));

    const conn = await SQLConnection.getConnection();
    const dirId = (await gm.getDirIdAndTime(conn, parent.name, parent.path))!.id;
    await gm.getParentDirFromId(conn, session, dirId);
    const cache = () => conn.getRepository(ProjectedDirectoryCacheEntity)
      .createQueryBuilder('c').leftJoinAndSelect('c.cover', 'cover').getOne();
    expect((await cache())!.cover!.name).to.equal(photo2.name);
    expect(await conn.getRepository(PersonJunctionTable).count()).to.equal(3);

    full.media = full.media.filter(m => m.name !== photo2.name);
    await im.saveToDB(full);

    expect((await conn.getRepository(MediaEntity).find()).map(m => m.name)).to.deep.equal([photo1.name]);
    expect(await conn.getRepository(PersonJunctionTable).count()).to.equal(1);
    const c = await cache();
    // the cover is set to NULL by the DB and the cache is invalidated
    expect(c!.valid).to.equal(false);
    expect(c!.cover).to.equal(null);
  });

  it('should move a face to the photo it is on after reindexing', async () => {
    const im = new IndexingManagerTest();
    const personName = 'Alice Smith';
    const face = [{name: personName, box: {left: 1, top: 1, width: 1, height: 1}}];

    const parent = TestHelper.getRandomizedDirectoryEntry(null, 'Parent');
    const photo1 = TestHelper.getRandomizedPhotoEntry(parent, 'Photo1', 0);
    const photo2 = TestHelper.getRandomizedPhotoEntry(parent, 'Photo2', 0);
    photo1.metadata.faces = face;
    DirectoryDTOUtils.removeReferences(parent);
    const full = Utils.clone(parent) as ParentDirectoryDTO;
    await im.saveToDB(Utils.clone(full));

    const conn = await SQLConnection.getConnection();
    const facesOn = async (): Promise<string[]> => (await conn.getRepository(PersonJunctionTable).createQueryBuilder('face')
      .innerJoinAndSelect('face.media', 'media').innerJoin('face.person', 'person')
      .where('person.name = :name', {name: personName}).getMany()).map(f => f.media.name);
    expect(await facesOn()).to.deep.equal([photo1.name]);

    // the face moved to the other photo of the same folder (e.g. its metadata was fixed)
    delete (full.media.find(m => m.name === photo1.name)!.metadata as PhotoMetadata).faces;
    (full.media.find(m => m.name === photo2.name)!.metadata as PhotoMetadata).faces = face;
    await im.saveToDB(Utils.clone(full));

    expect(await facesOn()).to.deep.equal([photo2.name]);
  });

  it('should clear the metadata that was removed from the file after reindexing', async () => {
    const im = new IndexingManagerTest();
    const parent = TestHelper.getRandomizedDirectoryEntry(null, 'Parent');
    const photo = TestHelper.getRandomizedPhotoEntry(parent, 'Photo1', 1, 3);
    photo.metadata.caption = 'Old caption';
    photo.metadata.title = 'Old title';
    const video = TestHelper.getVideoEntry(parent);
    video.metadata.caption = 'Old video caption';
    video.metadata.title = 'Old video title';
    video.metadata.keywords = ['old keyword'];
    video.metadata.rating = 2;
    DirectoryDTOUtils.removeReferences(parent);
    const full = Utils.clone(parent) as ParentDirectoryDTO;
    await im.saveToDB(Utils.clone(full));

    // MetadataLoader leaves out (or leaves undefined) what the file does not have
    const photoMetadata = full.media.find(m => m.name === photo.name)!.metadata as PhotoMetadata;
    photoMetadata.caption = undefined;
    photoMetadata.title = undefined;
    photoMetadata.creationDateOffset = undefined;
    delete photoMetadata.keywords;
    delete photoMetadata.rating;
    delete photoMetadata.faces;
    delete photoMetadata.cameraData;
    delete photoMetadata.positionData;
    const videoMetadata = full.media.find(m => m.name === video.name)!.metadata;
    videoMetadata.caption = undefined;
    videoMetadata.title = undefined;
    delete videoMetadata.keywords;
    delete videoMetadata.rating;
    await im.saveToDB(Utils.clone(full));

    const conn = await SQLConnection.getConnection();
    const load = (name: string) => conn.getRepository(MediaEntity).createQueryBuilder('media')
      .addSelect(['media.metadata.persons', 'media.metadata.personsLength'])
      .where('media.name = :name', {name}).getOneOrFail();
    const savedPhoto = (await load(photo.name)).metadata as PhotoMetadata & { persons: string[], personsLength: number };
    expect(savedPhoto.caption).to.equal(null);
    expect(savedPhoto.title).to.equal(null);
    expect((await conn.getRepository(MediaEntity).createQueryBuilder('media')
      .select('media.metadata.creationDateOffset', 'offset').where('media.name = :name', {name: photo.name}).getRawOne())!.offset).to.equal(null);
    expect(savedPhoto.keywords).to.equal(null);
    expect(savedPhoto.rating).to.equal(null);
    expect(savedPhoto.faces).to.equal(null);
    expect(savedPhoto.persons).to.equal(null);
    expect(savedPhoto.personsLength).to.equal(0);
    expect(savedPhoto.cameraData).to.deep.equal({ISO: null, model: null, make: null, fStop: null, exposure: null, focalLength: null, lens: null});
    expect(savedPhoto.positionData).to.deep.equal({GPSData: {latitude: null, longitude: null}, country: null, state: null, city: null});
    const savedVideo = (await load(video.name)).metadata;
    expect(savedVideo.caption).to.equal(null);
    expect(savedVideo.title).to.equal(null);
    expect(savedVideo.keywords).to.equal(null);
    expect(savedVideo.rating).to.equal(null);
  });

  it('should avoid race condition', async () => {
    const conn = await SQLConnection.getConnection();
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;
    Config.MetaFile.gpx = true;
    Config.MetaFile.markdown = true;
    Config.MetaFile.pg2conf = true;
    const parent = TestHelper.getRandomizedDirectoryEntry();
    TestHelper.getRandomizedPhotoEntry(parent, 'Photo1', 2, 2);
    TestHelper.getRandomizedPhotoEntry(parent, 'Photo2', 2, 3);
    TestHelper.getRandomizedGPXEntry(parent, 'GPX1');
    const subDir = TestHelper.getRandomizedDirectoryEntry(parent, 'subDir');
    const sp1 = TestHelper.getRandomizedPhotoEntry(subDir, 'subPhoto1', 1, 5);
    const sp2 = TestHelper.getRandomizedPhotoEntry(subDir, 'subPhoto2', 1, 3);
    Config.AlbumCover.Sorting = [new ClientSortingConfig(SortByTypes.Rating, false)];

    DirectoryDTOUtils.removeReferences(parent);
    const s1 = im.queueForSave(Utils.clone(parent) as ParentDirectoryDTO);
    const s2 = im.queueForSave(Utils.clone(parent) as ParentDirectoryDTO);
    const s3 = im.queueForSave(Utils.clone(parent) as ParentDirectoryDTO);

    await Promise.all([s1, s2, s3]);

    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, parent.name, parent.path))!.id);

    DirectoryDTOUtils.removeReferences(selected);
    removeIds(selected);
    setPartial(subDir);
    parent.directories!.forEach(d => delete (d.cache!.cover!.metadata as {faces?: unknown}).faces);
    delete sp1.metadata.faces;
    delete sp2.metadata.faces;
    expect(Utils.clone(Utils.removeNullOrEmptyObj(selected)))
      .to.deep.equalInAnyOrder(Utils.removeNullOrEmptyObj(indexifyReturn(parent)));
  });

  it('should reset DB', async () => {
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    const parent = TestHelper.getRandomizedDirectoryEntry();
    TestHelper.getRandomizedPhotoEntry(parent, 'Photo1', 2, 3);
    TestHelper.getRandomizedPhotoEntry(parent, 'Photo2', 2, 4);

    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);

    const conn = await SQLConnection.getConnection();
    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, parent.name, parent.path))!.id);

    DirectoryDTOUtils.removeReferences(selected);
    removeIds(selected);
    expect(Utils.clone(Utils.removeNullOrEmptyObj(selected)))
      .to.deep.equal(Utils.removeNullOrEmptyObj(indexifyReturn(parent)));

    await im.resetDB();
    const selectReset = await gm.getDirIdAndTime(conn, parent.name, parent.path);
    expect(selectReset).to.deep.equal(null);
  });


  (it('should save 1500 photos', async () => {
    const conn = await SQLConnection.getConnection();
    const gm = new GalleryManagerTest();
    const im = new IndexingManagerTest();
    const session = DBTestHelper.defaultSession;

    Config.MetaFile.gpx = true;
    Config.MetaFile.markdown = true;
    Config.MetaFile.pg2conf = true;
    const parent = TestHelper.getRandomizedDirectoryEntry();
    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(Utils.clone(parent) as ParentDirectoryDTO);
    const subDir = TestHelper.getRandomizedDirectoryEntry(parent, 'subDir');
    for (let i = 0; i < 1500; i++) {
      TestHelper.getRandomizedPhotoEntry(subDir, 'p' + i);
    }

    DirectoryDTOUtils.removeReferences(parent);
    await im.saveToDB(subDir as ParentDirectoryDTO);

    const selected = await gm.getParentDirFromId(conn, session,
      (await gm.getDirIdAndTime(conn, subDir.name, subDir.path))!.id);
    expect(selected.media.length).to.equal(subDir.media!.length);
  }) as any).timeout(40000);

  it('should not save the media again when reindexing an unchanged folder', async () => {
    Config.Faces.enabled = true;
    Config.Media.folder = path.join(__dirname, '/../../../assets');
    ProjectPath.ImageFolder = path.join(__dirname, '/../../../assets');
    const im = new IndexingManagerTest();
    await im.saveToDB(await DiskManager.scanDirectory('/'));

    const saved: string[] = [];
    const saveChunk = im['saveChunk'].bind(im);
    im['saveChunk'] = <T extends ObjectLiteral>(repository: Repository<T>, entities: T[], size: number): Promise<T[]> => {
      saved.push(...entities.map(e => (e as unknown as MediaDTO).name));
      return saveChunk(repository, entities, size);
    };
    await im.saveToDB(await DiskManager.scanDirectory('/'));

    expect(saved).to.deep.equal([]);
  });

  it('should save .md with date', async () => {
    Config.Album.enabled = true;
    Config.Faces.enabled = true;

    Config.Media.folder = path.join(__dirname, '/../../../assets');
    ProjectPath.ImageFolder = path.join(__dirname, '/../../../assets');
    const im = new IndexingManagerTest();
    const gm = new GalleryManagerTest();
    const session = DBTestHelper.defaultSession;

    const d = await DiskManager.scanDirectory('/');

    await im.saveToDB(d);

    const dir = await gm.listDirectory(session, '/');
    expect(dir!.metaFile).to.be.an('array');

    expect(dir!.metaFile).to.be.deep.equal([
      {
        date: 1126455782000,
        id: 1,
        name: 'index.md'
      }
    ]);
  });

  describe('Test listDirectory', async () => {
    const statSync = fs.statSync;
    let dirTime = 0;
    const indexedTime = {
      lastScanned: 0,
      lastModified: 0
    };

    beforeEach(() => {
      dirTime = 0;

      ObjectManagers.getInstance().IndexingManager = new IndexingManagerTest();
      indexedTime.lastModified = 0;
      indexedTime.lastScanned = 0;
    });

    afterEach(() => {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      fs.statSync = statSync;
    });

    it('with re indexing severity low', async () => {
      Config.Indexing.reIndexingSensitivity = ReIndexingSensitivity.low;

      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      fs.statSync = () => ({ctime: new Date(dirTime), mtime: new Date(dirTime)});
      const gm = new GalleryManagerTest();
      const session = DBTestHelper.defaultSession;
      gm.getDirIdAndTime = () => {
        return Promise.resolve(indexedTime as any);
      };
      gm.getParentDirFromId = (): Promise<ParentDirectoryDTO> => {
        return Promise.resolve(indexedTime) as unknown as Promise<ParentDirectoryDTO>;
      };

      ObjectManagers.getInstance().IndexingManager.indexDirectory = () => {
        return Promise.resolve('indexing') as any;
      };

      indexedTime.lastScanned = null!;
      expect(await gm.listDirectory(session, './')).to.be.equal('indexing');
      indexedTime.lastModified = 0;
      dirTime = 1;
      expect(await gm.listDirectory(session, './')).to.be.equal('indexing');
      indexedTime.lastScanned = 10;
      indexedTime.lastModified = 1;
      dirTime = 1;
      expect(await gm.listDirectory(session, './')).to.be.equal(indexedTime);
      expect(await gm.listDirectory(session, './', 1, 10))
        .to.be.equal(null);


    });
  });


  describe('indexDirectory(waitForSave)', async () => {
    beforeEach(async () => {
      await sqlHelper.initDB();
    });

    afterEach(async () => {
      sqlHelper.resetConfig();
      await sqlHelper.clearDB();
    });

    it('resolves after the specific directory is saved and does not wait for the whole queue (even with duplicates)', async () => {
      // Ensure ImageFolder is non-empty for the empty-root guard
      Config.Album.enabled = true;
      Config.Faces.enabled = true;
      ProjectPath.reset();
      Config.Media.folder = path.join(__dirname, '/../../../assets');
      ProjectPath.ImageFolder = path.join(__dirname, '/../../../assets');

      const completedSaves: string[] = [];

      class IMWithDelay extends IndexingManager {
        public override async saveToDB(scannedDirectory: ParentDirectoryDTO): Promise<void> {
          // mimic original concurrency guard
          (this as any).isSaving = true;
          try {
            if (scannedDirectory.name === 'B') {
              await new Promise((res) => setTimeout(res, 30));
              completedSaves.push('B');
              return;
            }
            if (scannedDirectory.name === 'C') {
              await new Promise((res) => setTimeout(res, 80));
              completedSaves.push('C');
              return;
            }
            await new Promise((res) => setTimeout(res, 10));
            completedSaves.push(scannedDirectory.name);
          } finally {
            (this as any).isSaving = false;
          }
        }
      }

      // Stub DiskManager.scanDirectory to return consistent DTOs
      const originalScan = DiskManager.scanDirectory;
      const makeDir = (name: string): ParentDirectoryDTO => ({
        name,
        path: path.join(path.sep),
        mediaCount: 0,
        lastModified: 1,
        lastScanned: 1,
        youngestMedia: 0,
        oldestMedia: 0,
        directories: [],
        media: [],
        metaFile: []
      } as unknown as ParentDirectoryDTO);

      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      DiskManager.scanDirectory = async (rel: string): Promise<ParentDirectoryDTO> => makeDir(rel);

      const im = new IMWithDelay();

      try {
        // Queue two saves for the same directory ('B'), then another different directory ('C')
        const pB1 = im.indexDirectory('B', true);
        const pB2 = im.indexDirectory('B', true);
        const pC = im.indexDirectory('C', true); // queued after Bs and slower

        // Wait for first 'B' save only; should not wait for 'C'
        await pB1;
        expect(completedSaves[0]).to.equal('B');
        expect(completedSaves.filter(n => n === 'B').length).to.be.equal(1);
        expect(completedSaves.includes('C')).to.equal(false);

        // Wait for second 'B' save; regardless of dedupe, it should finish before 'C'
        await pB2;
        expect(completedSaves.filter(n => n === 'B').length).to.be.equal(2);
        expect(completedSaves.includes('C')).to.equal(false);

        // Now ensure 'C' completes afterwards
        await pC;
        expect(completedSaves[completedSaves.length - 1]).to.equal('C');
      } finally {
        // restore stubs
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        DiskManager.scanDirectory = originalScan;
        ProjectPath.reset();
      }
    });
  });

  describe('should index .pg2conf', async () => {


    it('.saved_searches.pg2conf', async () => {
      Config.Album.enabled = true;
      Config.Faces.enabled = true;

      Config.Media.folder = path.join(__dirname, '/../../../assets');
      ProjectPath.ImageFolder = path.join(__dirname, '/../../../assets');
      const im = new IndexingManagerTest();
      const am = new AlbumManager();

      const dir = await DiskManager.scanDirectory('/');
      const p = Utils.clone(dir.media.find(m => m.name === 'exiftool.jpg')); // .saved_searches.pg2conf should match this file
      p!.directory = {
        path: dir.path,
        name: dir.name
      };
      await im.saveToDB(dir);

      const albums = await am.getAll(DBTestHelper.defaultSession);
      expect(albums).to.be.deep.equal([
        {
          id: 1,
          name: 'Alvin',
          locked: true,
          cache: {
            cover: makePreview(Utils.clone(p!)),
            id: 1,
            itemCount: 1,
            oldestMedia: p!.metadata.creationDate,
            valid: true,
            youngestMedia: p!.metadata.creationDate,
          },
          searchQuery: {
            type: SearchQueryTypes.person,
            value: 'Alvin',
            matchType: TextSearchQueryMatchTypes.like
          } as TextSearch
        }
      ]);
    });
  });
});
