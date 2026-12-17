import {expect} from 'chai';
import {ContentWrapper, ContentWrapperUtils} from '../../../src/common/entities/ContentWrapper';
import {TestHelper} from '../../TestHelper';
import {DirectoryPathDTO, ParentDirectoryDTO} from '../../../src/common/entities/DirectoryDTO';
import {SearchResultDTO} from '../../../src/common/entities/SearchResultDTO';
import {SearchQueryTypes, TextSearch} from '../../../src/common/entities/SearchQueryDTO';
import {Utils} from '../../../src/common/Utils';
import {MediaDTOUtils} from '../../../src/common/entities/MediaDTO';
import {VideoDTO} from '../../../src/common/entities/VideoDTO';
import {PhotoDTO} from '../../../src/common/entities/PhotoDTO';


describe('ContentWrapper', () => {

  const cleanUpCW = (cw: ContentWrapper): ContentWrapper => {
    if (typeof cw.notModified === 'undefined') {
      delete cw.notModified;
    }

    const content = (cw?.directory ? cw.directory : cw?.searchResult);
    for (const m of content!.media) {
      if (MediaDTOUtils.isPhoto(m)) {
        delete ((m as VideoDTO).metadata as {bitRate?: unknown}).bitRate;
        delete ((m as VideoDTO).metadata as {duration?: unknown}).duration;
        if (!(m as PhotoDTO).metadata.caption) {
          delete (m as PhotoDTO).metadata.caption;
        }
      } else if (MediaDTOUtils.isVideo(m)) {
        delete (m as PhotoDTO).metadata.rating;
        delete (m as PhotoDTO).metadata.caption;
        delete (m as PhotoDTO).metadata.cameraData;
        delete (m as PhotoDTO).metadata.keywords;
        delete (m as PhotoDTO).metadata.faces;
        delete (m as PhotoDTO).metadata.positionData;
      }
      if (m.missingThumbnails === 0) {
        delete m.missingThumbnails;
      }
    }
    if (!(content!.directories?.length > 0)) {
      delete (content! as {directories?: unknown}).directories;
    }
    for (const metaFile of content!.metaFile) {
      delete (metaFile as {id?: unknown}).id;
    }
    return cw;
  };

  it('pack and unpack directory', () => {
    const parent = TestHelper.getDirectoryEntry();
    TestHelper.getPhotoEntry(parent);
    TestHelper.getPhotoEntry1(parent);
    TestHelper.getPhotoEntry2(parent);
    TestHelper.getVideoEntry(parent);
    TestHelper.getGPXEntry(parent);
    const parentOrig = TestHelper.getDirectoryEntry();
    TestHelper.getPhotoEntry(parentOrig);
    TestHelper.getPhotoEntry1(parentOrig);
    TestHelper.getPhotoEntry2(parentOrig);
    TestHelper.getVideoEntry(parentOrig);
    TestHelper.getGPXEntry(parentOrig);
    const cwOrig = ContentWrapperUtils.build(parentOrig as ParentDirectoryDTO, null);
    const cw = ContentWrapperUtils.build(parent as ParentDirectoryDTO, null);
    expect(ContentWrapperUtils.unpack(ContentWrapperUtils.pack(cw))).to.deep.equals(cleanUpCW(cwOrig));
  });


  it('pack and unpack search result', () => {

    const parent: DirectoryPathDTO = {
      name: 'parent',
      path: ''
    };

    const subDir: DirectoryPathDTO = {
      name: 'subDir',
      path: 'parent/'
    };

    const sr: SearchResultDTO = {
      directories: [subDir as any],
      media: [TestHelper.getPhotoEntry(parent),
        TestHelper.getPhotoEntry1(parent),
        TestHelper.getPhotoEntry2(subDir),
        TestHelper.getVideoEntry(parent)
      ],
      metaFile: [
        TestHelper.getGPXEntry(parent)],
      resultOverflow: false,
      searchQuery: {type: SearchQueryTypes.any_text, value: ''} as TextSearch
    };

    const cw = ContentWrapperUtils.build(null, sr);
    expect(ContentWrapperUtils.unpack(ContentWrapperUtils.pack(Utils.clone(cw)))).to.deep.equals(cleanUpCW(cw));
  });

  it('should pack and unpack a face without a region', () => {
    const parent = TestHelper.getDirectoryEntry();
    const faces = TestHelper.getPhotoEntry1(parent).metadata.faces!;
    faces.push({name: 'Only Tagged'});
    const expected = Utils.clone(faces);
    const packed = ContentWrapperUtils.pack(ContentWrapperUtils.build(parent as ParentDirectoryDTO, null));
    const unpacked = ContentWrapperUtils.unpack(JSON.parse(JSON.stringify(packed)));
    expect((unpacked.directory!.media[0] as PhotoDTO).metadata.faces).to.deep.equal(expected);
  });

  it('should keep the relevance of a ranked search result, also 0', () => {
    const parent: DirectoryPathDTO = {name: 'parent', path: ''};
    const media = [0.8, 0, undefined].map(relevance => ({...TestHelper.getPhotoEntry(parent), relevance}));
    const sr = {directories: [], media, metaFile: [], resultOverflow: false, searchQuery: {type: SearchQueryTypes.any_text, value: 'a'}};
    const packed = ContentWrapperUtils.pack(ContentWrapperUtils.build(null, sr as SearchResultDTO));
    const unpacked = ContentWrapperUtils.unpack(JSON.parse(JSON.stringify(packed)));
    expect(unpacked.searchResult!.media.map(m => m.relevance)).to.deep.equal([0.8, 0, undefined]);
  });

  describe('packed format', () => {
    const directory = {id: 5, path: './', name: 'Árvíztűrő'};
    const photo = () => ({
      id: 1, name: 'a.jpg', directory: {...directory}, missingThumbnails: 4,
      metadata: {
        size: {width: 40, height: 30}, creationDate: 2000, creationDateOffset: '+02:00', fileSize: 9,
        rating: 5, caption: 'caption', title: 'title', keywords: ['k1', 'k2'],
        faces: [{name: 'Person', box: {top: 1, left: 2, height: 3, width: 4}}],
        cameraData: {ISO: 100, make: 'make', model: 'model', lens: 'lens', fStop: 2, exposure: 0.5, focalLength: 35},
        positionData: {country: 'country', city: 'city', state: 'state', GPSData: {latitude: 47, longitude: 0}},
        bitRate: null, duration: null, fps: null
      }
    });
    // a photo with nothing but the mandatory data, like the DB returns it
    const emptyPhoto = () => ({
      id: 2, name: 'b.jpg', directory: {...directory},
      metadata: {
        size: {width: 1, height: 2}, creationDate: 0, creationDateOffset: undefined, fileSize: 0,
        rating: 0, caption: '', title: null, keywords: [], faces: null,
        cameraData: {ISO: null, make: null, model: null, lens: null, fStop: 0, exposure: null, focalLength: null},
        positionData: {country: null, city: null, state: null, GPSData: {latitude: null, longitude: null}},
        bitRate: null, duration: null, fps: null
      }
    });
    const video = () => ({
      id: 3, name: 'c.MP4', directory: {...directory}, liveVideoPath: 'l.mov', liveVideoInfo: {name: 'l.mov', fps: null},
      metadata: {
        size: {width: 1, height: 2}, creationDate: 1000, fileSize: 3, bitRate: 7, duration: 8, fps: 25,
        caption: 'c', faces: [], cameraData: {ISO: 1}, positionData: {country: 'country', GPSData: {latitude: 47.5, longitude: 19}}, keywords: ['k2']
      }
    });

    const packedMedia = [
      {
        n: 'a.jpg', t: 4, m: {
          d: [40, 30], t: 2, o: 120, s: 9, r: 5, a: 'caption', h: 'title', k: [0, 1], f: [[1, 2, 3, 4, 0]],
          c: {i: 100, m: 0, o: 1, l: 0, s: 2, e: 0.5, a: 35}, p: {c: 2, cy: 3, s: 4, g: [47, 0]}
        }
      },
      {n: 'b.jpg', m: {d: [1, 2], t: 0, s: 0, rating: 0, caption: '', c: {fStop: 0}}},
      {n: 'c.MP4', l: 'l.mov', li: {name: 'l.mov'}, m: {d: [1, 2], t: 1, s: 3, bitRate: 7, duration: 8, fps: 25, k: [1], p: {c: 2, g: [47.5, 19]}}}
    ];
    const packedMap = {
      faces: ['Person'], keywords: ['k1', 'k2', 'country', 'city', 'state'], lens: ['lens'], camera: ['make', 'model']
    };

    it('should pack a search result', () => {
      const searchQuery = {type: SearchQueryTypes.any_text, value: ''} as TextSearch;
      const packed = ContentWrapperUtils.pack({
        searchResult: {
          searchQuery, resultOverflow: false, directories: [], media: [photo(), emptyPhoto(), video()],
          metaFile: [{id: 4, name: 'd.gpx', directory: {...directory}}]
        } as unknown as SearchResultDTO
      });
      expect(packed).to.deep.equal({
        map: {...packedMap, directories: [{path: './', name: 'Árvíztűrő'}]},
        searchResult: {
          searchQuery, resultOverflow: false,
          media: packedMedia.map(m => ({...m, d: 0})),
          metaFile: [{n: 'd.gpx', d: 0}]
        }
      });
    });

    it('should pack a directory', () => {
      const packed = ContentWrapperUtils.pack({
        directory: {
          ...directory, lastModified: 1, cache: {id: 1, valid: true, projectionKey: 'key', mediaCount: 3, oldestMedia: null},
          media: [photo(), emptyPhoto(), video()], metaFile: [{id: 4, name: 'd.gpx', directory: {...directory}}],
          directories: [{id: 6, path: 'Árvíztűrő/', name: 'sub', media: [], parent: {}, cache: {mediaCount: 0, cover: photo()}}]
        } as unknown as ParentDirectoryDTO
      });
      const {id, ...cover} = photo();
      expect(Utils.clone(packed)).to.deep.equal({
        map: packedMap,
        directory: {
          ...directory, lastModified: 1, cache: {mediaCount: 3}, media: packedMedia, metaFile: [{n: 'd.gpx'}],
          directories: [{
            id: 6, path: 'Árvíztűrő/', name: 'sub',
            cache: {mediaCount: 0, cover: Utils.removeNullOrEmptyObj({...cover, directory: {path: './', name: 'Árvíztűrő'}})}
          }]
        }
      });
    });
  });

  describe('equals', () => {

    it('should directory equal', () => {
      const parent = TestHelper.getDirectoryEntry();
      TestHelper.getPhotoEntry(parent);
      TestHelper.getPhotoEntry1(parent);
      TestHelper.getPhotoEntry2(parent);
      TestHelper.getVideoEntry(parent);
      TestHelper.getGPXEntry(parent);
      const parentOrig = TestHelper.getDirectoryEntry();
      TestHelper.getPhotoEntry(parentOrig);
      TestHelper.getPhotoEntry1(parentOrig);
      TestHelper.getPhotoEntry2(parentOrig);
      TestHelper.getVideoEntry(parentOrig);
      TestHelper.getGPXEntry(parentOrig);
      const cwOrig = ContentWrapperUtils.build(parentOrig as ParentDirectoryDTO, null);
      const cw = ContentWrapperUtils.build(parent as ParentDirectoryDTO, null);
      expect(ContentWrapperUtils.equals(cwOrig, cw)).to.equal(true);
      expect(ContentWrapperUtils.equals(cw, cwOrig)).to.equal(true);
    });


    it('should directory NOT equal when metafile is missing', () => {
      const parent = TestHelper.getDirectoryEntry();
      TestHelper.getPhotoEntry(parent);
      TestHelper.getPhotoEntry1(parent);
      TestHelper.getPhotoEntry2(parent);
      TestHelper.getVideoEntry(parent);
      const parentOrig = TestHelper.getDirectoryEntry();
      TestHelper.getPhotoEntry(parentOrig);
      TestHelper.getPhotoEntry1(parentOrig);
      TestHelper.getPhotoEntry2(parentOrig);
      TestHelper.getVideoEntry(parentOrig);
      TestHelper.getGPXEntry(parentOrig);
      const cwOrig = ContentWrapperUtils.build(parentOrig as ParentDirectoryDTO, null);
      const cw = ContentWrapperUtils.build(parent as ParentDirectoryDTO, null);

      expect(cwOrig).to.not.deep.equals(cw);
      expect(ContentWrapperUtils.equals(cwOrig, cw)).to.equals(false);
      expect(ContentWrapperUtils.equals(cw, cwOrig)).to.equals(false);
    });

    it('should directory NOT equal when metafile is missing', () => {
      const parent = TestHelper.getDirectoryEntry();
      TestHelper.getPhotoEntry(parent);
      TestHelper.getPhotoEntry1(parent);
      TestHelper.getPhotoEntry2(parent);
      TestHelper.getVideoEntry(parent);
      TestHelper.getGPXEntry(parent);
      parent.metaFile[0].name = 'new name';
      const parentOrig = TestHelper.getDirectoryEntry();
      TestHelper.getPhotoEntry(parentOrig);
      TestHelper.getPhotoEntry1(parentOrig);
      TestHelper.getPhotoEntry2(parentOrig);
      TestHelper.getVideoEntry(parentOrig);
      TestHelper.getGPXEntry(parentOrig);
      const cwOrig = ContentWrapperUtils.build(parentOrig as ParentDirectoryDTO, null);
      const cw = ContentWrapperUtils.build(parent as ParentDirectoryDTO, null);

      expect(cwOrig).to.not.deep.equals(cw);
      expect(ContentWrapperUtils.equals(cwOrig, cw)).to.equals(false);
      expect(ContentWrapperUtils.equals(cw, cwOrig)).to.equals(false);
    });
    it('should directory NOT equal when media is different', () => {
      const parent = TestHelper.getDirectoryEntry();
      TestHelper.getPhotoEntry(parent);
      TestHelper.getPhotoEntry1(parent);
      TestHelper.getPhotoEntry2(parent);
      TestHelper.getVideoEntry(parent);
      TestHelper.getGPXEntry(parent);
      const parentOrig = TestHelper.getDirectoryEntry();
      TestHelper.getPhotoEntry(parentOrig);
      TestHelper.getPhotoEntry1(parentOrig);
      TestHelper.getPhotoEntry2(parentOrig);
      TestHelper.getVideoEntry(parentOrig);
      TestHelper.getGPXEntry(parentOrig);
      const cwOrig = ContentWrapperUtils.build(parentOrig as ParentDirectoryDTO, null);
      const cw = ContentWrapperUtils.build(parent as ParentDirectoryDTO, null);

      const test = (outcome: boolean, reason?: string) => {

        expect(ContentWrapperUtils.equals(cwOrig, cw)).to.equals(outcome, reason);
        expect(ContentWrapperUtils.equals(cw, cwOrig)).to.equals(outcome, reason);
      };

      test(true, 'no diff');
      let tmp: any = parent.media[0].name;
      parent.media[0].name = 'new name';
      test(false, 'new name');
      parent.media[0].name = tmp;
      test(true);

      tmp = parent.media[0].metadata.size.height;
      parent.media[0].metadata.size.height = -1;
      test(false);
      parent.media[0].metadata.size.height = tmp;
      test(true);
      tmp = parent.media.pop();
      test(false);
      parent.media.push(tmp);
      test(true);
      tmp = parent.media.shift();
      test(false);
      parent.media.push(tmp); // order should not matter
      test(true, 'different order, but same elements');
      tmp = parent.media;
      parent.media = null!;
      test(false);
      parent.media = tmp;
      test(true);

    });

    it('should NOT equal when notModified flag differs', () => {
      const parent = TestHelper.getDirectoryEntry();
      TestHelper.getPhotoEntry(parent);
      const cw1 = ContentWrapperUtils.build(parent as ParentDirectoryDTO, null, true);
      const cw2 = ContentWrapperUtils.build(parent as ParentDirectoryDTO, null, false);
      const cw3 = ContentWrapperUtils.build(parent as ParentDirectoryDTO, null, true);

      expect(ContentWrapperUtils.equals(cw1, cw2)).to.equal(false);

      expect(ContentWrapperUtils.equals(cw1, cw3)).to.equal(true);
    });

    it('should handle null and undefined inputs safely', () => {
      const parent = TestHelper.getDirectoryEntry();
      const cw = ContentWrapperUtils.build(parent as ParentDirectoryDTO, null);

      // both null
      expect(ContentWrapperUtils.equals(null as any, null as any)).to.equal(true);
      // one null
      expect(ContentWrapperUtils.equals(cw, null as any)).to.equal(false);
      expect(ContentWrapperUtils.equals(null as any, cw)).to.equal(false);
    });

    it('should NOT equal when directory properties differ', () => {
      const parent1 = TestHelper.getDirectoryEntry();
      const parent2 = TestHelper.getDirectoryEntry();

      parent2.name = 'different name';
      const cw1 = ContentWrapperUtils.build(parent1 as ParentDirectoryDTO, null);
      const cw2 = ContentWrapperUtils.build(parent2 as ParentDirectoryDTO, null);

      expect(ContentWrapperUtils.equals(cw1, cw2)).to.equal(false);
    });
    it('should NOT equal when subdirectories differ', () => {
      const parent1 = TestHelper.getDirectoryEntry();
      const parent2 = TestHelper.getDirectoryEntry();

      parent1.directories.push(TestHelper.getDirectoryEntry(parent1, 'sub'));
      // parent2 has no subdirectories

      const cw1 = ContentWrapperUtils.build(parent1 as ParentDirectoryDTO, null);
      const cw2 = ContentWrapperUtils.build(parent2 as ParentDirectoryDTO, null);

      expect(ContentWrapperUtils.equals(cw1, cw2)).to.equal(false);
    });
    it('should equal when comparing the same object reference', () => {
      const parent = TestHelper.getDirectoryEntry();
      const cw = ContentWrapperUtils.build(parent as ParentDirectoryDTO, null);
      expect(ContentWrapperUtils.equals(cw, cw)).to.equal(true);
    });

    it('should still equal when subdirectories are in different order', () => {
      const parent1 = TestHelper.getDirectoryEntry();
      const sub1 = TestHelper.getDirectoryEntry(parent1, 'a');
      const sub2 = TestHelper.getDirectoryEntry(parent1, 'b');
      parent1.directories = [sub1, sub2];

      const parent2 = TestHelper.getDirectoryEntry();
      const sub3 = TestHelper.getDirectoryEntry(parent2, 'b');
      const sub4 = TestHelper.getDirectoryEntry(parent2, 'a');
      parent2.directories = [sub3, sub4];

      const cw1 = ContentWrapperUtils.build(parent1 as ParentDirectoryDTO, null);
      const cw2 = ContentWrapperUtils.build(parent2 as ParentDirectoryDTO, null);

      expect(ContentWrapperUtils.equals(cw1, cw2)).to.equal(true);
    });

    it('should equal when both directories have no media or metafiles', () => {
      const parent1 = TestHelper.getDirectoryEntry();
      const parent2 = TestHelper.getDirectoryEntry();
      parent1.media = [];
      parent2.media = [];
      parent1.metaFile = [];
      parent2.metaFile = [];

      const cw1 = ContentWrapperUtils.build(parent1 as ParentDirectoryDTO, null);
      const cw2 = ContentWrapperUtils.build(parent2 as ParentDirectoryDTO, null);

      expect(ContentWrapperUtils.equals(cw1, cw2)).to.equal(true);
    });

    it('should equal when search results are identical', () => {
      const dir1 = TestHelper.getDirectoryEntry();
      const dir2 = TestHelper.getDirectoryEntry();
      const p1 = TestHelper.getPhotoEntry(dir1);
      const p2 = TestHelper.getPhotoEntry(dir2);

      const sr1 = {
        searchQuery: { type: SearchQueryTypes.any_text, value: '' } as TextSearch,
        directories: [dir1],
        media: [p1],
        metaFile: [],
        resultOverflow: true
      } as SearchResultDTO;

      const sr2 = {
        searchQuery: { type: SearchQueryTypes.any_text, value: '' } as TextSearch,
        directories: [dir2],
        media: [p2],
        metaFile: [],
        resultOverflow: true
      } as SearchResultDTO;

      const cw1 = ContentWrapperUtils.build(null, sr1);
      const cw2 = ContentWrapperUtils.build(null, sr2);
      expect(ContentWrapperUtils.equals(cw1, cw2)).to.equal(true);
    });

    it('should NOT equal when search result directories differ', () => {
      const dir1 = TestHelper.getDirectoryEntry();
      const dir2 = TestHelper.getDirectoryEntry();
      dir2.name = 'different';
      const p1 = TestHelper.getPhotoEntry(dir1);
      const p2 = TestHelper.getPhotoEntry(dir2);

      const sr1 = {
        searchQuery: { type: SearchQueryTypes.any_text, value: '' } as TextSearch,
        directories: [dir1],
        media: [p1],
        metaFile: [],
        resultOverflow: true
      } as SearchResultDTO;

      const sr2 = {
        searchQuery: { type: SearchQueryTypes.any_text, value: '' } as TextSearch,
        directories: [dir2],
        media: [p2],
        metaFile: [],
        resultOverflow: true
      } as SearchResultDTO;

      const cw1 = ContentWrapperUtils.build(null, sr1);
      const cw2 = ContentWrapperUtils.build(null, sr2);
      expect(ContentWrapperUtils.equals(cw1, cw2)).to.equal(false);
    });

    it('should NOT equal when search result media differ', () => {
      const dir1 = TestHelper.getDirectoryEntry();
      const dir2 = TestHelper.getDirectoryEntry();
      const p1 = TestHelper.getPhotoEntry(dir1);
      const p2 = TestHelper.getPhotoEntry(dir2);
      p2.name = 'renamed.jpg';

      const sr1 = {
        searchQuery: { type: SearchQueryTypes.any_text, value: '' } as TextSearch,
        directories: [dir1],
        media: [p1],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO;

      const sr2 = {
        searchQuery: { type: SearchQueryTypes.any_text, value: '' } as TextSearch,
        directories: [dir2],
        media: [p2],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO;

      const cw1 = ContentWrapperUtils.build(null, sr1);
      const cw2 = ContentWrapperUtils.build(null, sr2);
      expect(ContentWrapperUtils.equals(cw1, cw2)).to.equal(false);
    });

    it('should NOT equal when metaFile differs', () => {
      const dir1 = TestHelper.getDirectoryEntry();
      const dir2 = TestHelper.getDirectoryEntry();
      const p1 = TestHelper.getPhotoEntry(dir1);
      const p2 = TestHelper.getPhotoEntry(dir2);
      const gpx1 = TestHelper.getGPXEntry(dir1);
      const gpx2 = TestHelper.getGPXEntry(dir2);
      gpx2.name = 'renamed.gpx';

      const sr1 = {
        searchQuery: { type: SearchQueryTypes.any_text, value: '' } as TextSearch,
        directories: [dir1],
        media: [p1],
        metaFile: [gpx1],
        resultOverflow: false
      } as SearchResultDTO;

      const sr2 = {
        searchQuery: { type: SearchQueryTypes.any_text, value: '' } as TextSearch,
        directories: [dir2],
        media: [p2],
        metaFile: [gpx2],
        resultOverflow: false
      } as SearchResultDTO;

      const cw1 = ContentWrapperUtils.build(null, sr1);
      const cw2 = ContentWrapperUtils.build(null, sr2);
      expect(ContentWrapperUtils.equals(cw1, cw2)).to.equal(false);
    });

    it('should NOT equal when notModified flag differs', () => {
      const dir1 = TestHelper.getDirectoryEntry();
      const p1 = TestHelper.getPhotoEntry(dir1);

      const sr = {
        searchQuery: { type: SearchQueryTypes.any_text, value: '' } as TextSearch,
        directories: [dir1],
        media: [p1],
        metaFile: [],
        resultOverflow: true
      } as SearchResultDTO;

      const cw1 = ContentWrapperUtils.build(null, sr, true);
      const cw2 = ContentWrapperUtils.build(null, sr, false);
      expect(ContentWrapperUtils.equals(cw1, cw2)).to.equal(false);
    });

    it('should NOT equal when one is directory-based and other is search-based', () => {
      const dir = TestHelper.getDirectoryEntry();
      TestHelper.getPhotoEntry(dir);
      const cw1 = ContentWrapperUtils.build(dir as ParentDirectoryDTO, null);

      const sr = {
        searchQuery: { type: SearchQueryTypes.any_text, value: '' } as TextSearch,
        directories: [dir],
        media: dir.media,
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO;

      const cw2 = ContentWrapperUtils.build(null, sr);
      expect(ContentWrapperUtils.equals(cw1, cw2)).to.equal(false);
    });

    it('should NOT equal when one searchResult has missing media', () => {
      const dir1 = TestHelper.getDirectoryEntry();
      const dir2 = TestHelper.getDirectoryEntry();
      const p1 = TestHelper.getPhotoEntry(dir1);
      TestHelper.getPhotoEntry(dir2);

      const sr1 = {
        searchQuery: { type: SearchQueryTypes.any_text, value: '' } as TextSearch,
        directories: [dir1],
        media: [p1],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO;

      const sr2 = {
        searchQuery: { type: SearchQueryTypes.any_text, value: '' } as TextSearch,
        directories: [dir2],
        media: [],
        metaFile: [],
        resultOverflow: false
      } as SearchResultDTO;

      const cw1 = ContentWrapperUtils.build(null, sr1);
      const cw2 = ContentWrapperUtils.build(null, sr2);
      expect(ContentWrapperUtils.equals(cw1, cw2)).to.equal(false);
    });

    it('should NOT equal media when a metadata property is removed', () => {
      const dir = TestHelper.getDirectoryEntry();
      const p1 = TestHelper.getPhotoEntry(dir);
      p1.metadata.keywords = ['favorite'];
      // the directory references its media: clone without it
      const copy = () => {
        const {directory, ...rest} = p1;
        return {...Utils.clone(rest), directory} as PhotoDTO;
      };
      const p2 = copy();
      delete p2.metadata.keywords;

      expect(ContentWrapperUtils.equalsMedia(p1, copy())).to.equal(true);
      expect(ContentWrapperUtils.equalsMedia(p1, p2)).to.equal(false);
      expect(ContentWrapperUtils.equalsMedia(p2, p1)).to.equal(false);
    });
  });


  describe('availableParents', () => {
    it('should encode boolean lists to a bitmask that keeps the length', () => {
      expect(ContentWrapperUtils.booleansToBitmask([])).to.equal(0b1);
      expect(ContentWrapperUtils.booleansToBitmask([true, false])).to.equal(0b101);
      expect(ContentWrapperUtils.booleansToBitmask([false, false, false])).to.equal(0b1000);
      for (const list of [[], [true], [false], [true, false, true], [false, false, true, true],
        new Array(ContentWrapperUtils.MAX_BITMASK_LENGTH).fill(true),
        new Array(ContentWrapperUtils.MAX_BITMASK_LENGTH).fill(false)]) {
        expect(ContentWrapperUtils.bitmaskToBooleans(ContentWrapperUtils.booleansToBitmask(list)!), JSON.stringify(list))
          .to.deep.equal(list);
      }
    });

    it('should not encode too long lists', () => {
      expect(ContentWrapperUtils.booleansToBitmask(new Array(ContentWrapperUtils.MAX_BITMASK_LENGTH + 1).fill(true))).to.be.null;
    });

    it('should travel as a bitmask and unpack to a boolean list', () => {
      const dir = TestHelper.getDirectoryEntry(null, 'a') as unknown as ParentDirectoryDTO;
      dir.availableParents = [true, false, true];
      const packed = ContentWrapperUtils.pack(ContentWrapperUtils.build(Utils.clone(dir)));
      expect(packed.directory!.availableParents as unknown).to.equal(0b1101);
      expect(ContentWrapperUtils.unpack(packed).directory!.availableParents).to.deep.equal([true, false, true]);
    });

    it('should keep too long lists as boolean list', () => {
      const dir = TestHelper.getDirectoryEntry(null, 'a') as unknown as ParentDirectoryDTO;
      const list = new Array(60).fill(true);
      dir.availableParents = list;
      const packed = ContentWrapperUtils.pack(ContentWrapperUtils.build(Utils.clone(dir)));
      expect(packed.directory!.availableParents).to.deep.equal(list);
      expect(ContentWrapperUtils.unpack(packed).directory!.availableParents).to.deep.equal(list);
    });
  });
});
