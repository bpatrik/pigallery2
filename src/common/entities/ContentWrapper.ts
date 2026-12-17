import {DirectoryBaseDTO, DirectoryPathDTO, ParentDirectoryDTO} from './DirectoryDTO';
import {SearchResultDTO} from './SearchResultDTO';
import {Utils} from '../Utils';
import {LiveVideoInfo, MediaDimension, MediaDTO, MediaDTOUtils, RatingTypes} from './MediaDTO';
import {FaceRegionBox, GPSMetadata} from './PhotoDTO';
import {FileDTO} from './FileDTO';


export interface ContentWrapper {
  directory?: ParentDirectoryDTO | null;
  searchResult?: SearchResultDTO | null;
  notModified?: boolean;
}

export interface PackedContentWrapper {
  directory?: ParentDirectoryDTO | null;
  searchResult?: SearchResultDTO | null;
  notModified?: boolean;
  map: {
    faces: string[],
    keywords: string[],
    lens: string[],
    camera: string[],
    directories: DirectoryPathDTO[]
  };
  // temporal field
  reverseMap?: {
    faces: Map<string, number>,
    keywords: Map<string, number>,
    lens: Map<string, number>,
    camera: Map<string, number>,
    directories: Map<string, number>
  };
}


export interface ContentWrapperWithError extends ContentWrapper {
  error?: string;
}

export interface PackedContentWrapperWithError extends PackedContentWrapper {
  error?: string;
}

/**
 * The packer builds new media objects with short field names, the unpacker renames the fields in place.
 * The interfaces below list both the DTO and the packed field names of each level,
 * so the same object can be read before and after a field is renamed.
 * Map fields (e.g. `l` of the camera) hold the index of the value in PackedContentWrapper.map.
 */
interface PackedFace {
  name: string;
  box?: FaceRegionBox;
  b?: number[]; // [top, left, height, width]
}

interface PackedCameraData {
  lens?: string;
  l?: number;
  make?: string;
  m?: number;
  model?: string;
  o?: number;
  ISO?: number;
  i?: number;
  fStop?: number;
  s?: number;
  exposure?: number;
  e?: number;
  focalLength?: number;
  a?: number;
}

interface PackedPositionData {
  country?: string;
  c?: number;
  city?: string;
  cy?: number;
  state?: string;
  s?: number;
  GPSData?: GPSMetadata;
  g?: (number | undefined)[]; // [latitude, longitude]
}

interface PackedMetadata {
  size?: MediaDimension;
  d?: number[]; // [width, height]
  fileSize?: number;
  s?: number;
  creationDate?: number;
  t?: number; // in seconds
  creationDateOffset?: string;
  o?: number; // in minutes
  rating?: RatingTypes;
  r?: RatingTypes;
  caption?: string;
  a?: string;
  title?: string;
  h?: string;
  faces?: PackedFace[];
  f?: number[][]; // [...box, name], only [name] for a face without a region
  keywords?: string[];
  k?: number[];
  cameraData?: PackedCameraData;
  c?: PackedCameraData;
  positionData?: PackedPositionData;
  p?: PackedPositionData;
  // video only, dropped from photos
  bitRate?: number | null;
  duration?: number;
}

interface PackedFile {
  id?: number;
  directory?: DirectoryPathDTO & { id?: number };
  d?: number;
  name?: string;
  n?: string;
  missingThumbnails?: number;
  t?: number;
  liveVideoPath?: string;
  l?: string;
  liveVideoInfo?: LiveVideoInfo;
  li?: LiveVideoInfo;
  metadata?: PackedMetadata;
  m?: PackedMetadata;
  relevance?: number; // only in ranked search results, not packed
}

interface PackedDirectory {
  parent?: unknown;
  cache?: {
    id?: number;
    projectionKey?: string;
    directory?: unknown;
    valid?: boolean;
    cover?: { id?: number; directory: DirectoryPathDTO } | null;
  };
  media?: PackedFile[];
  metaFile?: PackedFile[];
  directories?: PackedDirectory[];
}

/**
 * Index of the value in the map, adds it if it is not there yet
 */
const toIndex = (map: string[], reverseMap: Map<string, number>, value: string): number => {
  let index = reverseMap.get(value);
  if (index === undefined) {
    index = map.length;
    reverseMap.set(value, index);
    map.push(value);
  }
  return index;
};

const isSet = <T>(value: T | null | undefined): value is T => value !== null && value !== undefined;

const hasFields = (o: object): boolean => Object.keys(o).length > 0;

/**
 * Copies a field under its packed name. A falsy value (e.g. rating: 0) keeps its name, an empty one is skipped.
 */
const packField = <T extends object>(from: T, to: T, name: keyof T, packedName: keyof T): void => {
  const value = from[name];
  if (isSet(value)) {
    to[value ? packedName : name] = value;
  }
};

export class ContentWrapperUtils {
  // the list length marker bit also needs to fit into a safe integer (2^53)
  public static readonly MAX_BITMASK_LENGTH = 52;

  static equals(cw1: ContentWrapper, cw2: ContentWrapper): boolean {
    if (cw1 === cw2) {
      console.log('the same objects');
      return true;
    }

    if (!cw1 || !cw2) {
      return false;
    }

    if (cw1.notModified !== cw2.notModified) {
      return false;
    }

    if (cw1.directory && !ContentWrapperUtils.equalsPartialDirectory(cw1.directory, cw2.directory)) {
      return false;
    }
    const c1 = cw1.directory || cw1.searchResult;
    const c2 = cw2.directory || cw2.searchResult;
    if (c1 === c2) {
      return true;
    }

    if (!c1 || !c2) {
      return false;
    }
    if (!this.equalsDirectories(c1.directories, c2.directories)) {
      return false;
    }
    if (!this.equalsFiles(c1.media, c2.media)) {
      return false;
    }
    if (!this.equalsFiles(c1.metaFile, c2.metaFile)) {
      return false;
    }

    return true;
  }

  static equalsMedia(d1: FileDTO | null | undefined, d2: FileDTO | null | undefined): boolean {
    if (d1 === d2) {
      return true;
    }
    if (!d1 || !d2) {
      return false;
    }
    const {directory: m1dir, ...pm1} = d1;
    const {directory: m2dir, ...pm2} = d2;

    if (m1dir.name !== m2dir.name || m1dir.path !== m2dir.path) {
      return false;
    }

    // equalsFilter only checks the properties of its second argument: compare
    // both ways, so a removed property (e.g. the last keyword) is noticed too.
    if (!Utils.equalsFilter(pm1, pm2) || !Utils.equalsFilter(pm2, pm1)) {
      return false;
    }

    return true;


  }

  static equalsPartialDirectory(d1: DirectoryBaseDTO | null | undefined, d2: DirectoryBaseDTO | null | undefined): boolean {
    if (d1 === d2) {
      return true;
    }
    if (!d1 || !d2) {
      return false;
    }

    if (!ContentWrapperUtils.equalsMedia(d1.cache?.cover, d2.cache?.cover)) {
      return false;
    }

    const {cover: d1cover, ...d1c} = d1.cache ?? {};
    const {cover: d2cover, ...d2c} = d2.cache ?? {};

    if (!Utils.equalsFilter(d1c, d2c)) {
      return false;
    }

    const {parent: d1parent, directories: d1directories, media: d1media, metaFile: d1metaFile, cache: d1cache, ...pd1} = d1;
    const {parent: d2parent, directories: d2directories, media: d2media, metaFile: d2metaFile, cache: d2cache, ...pd2} = d2;

    if (!Utils.equalsFilter(pd1, pd2)) {
      return false;
    }

    return true;

  }

  static equalsDirectories(d1: DirectoryBaseDTO[], d2: DirectoryBaseDTO[]): boolean {
    if (d1 === d2) {
      return true;
    }
    if (!d1 || !d2) {
      return false;
    }
    if (d1.length !== d2.length) {
      return false;
    }

    const fullPath = (d: DirectoryBaseDTO) => d.path + '/' + d.name;

    const d1c = d1.slice().sort((a, b) => fullPath(a).localeCompare(fullPath(b)));
    const d2c = d2.slice().sort((a, b) => fullPath(a).localeCompare(fullPath(b)));
    for (let i = 0; i < d1.length; ++i) {
      if (ContentWrapperUtils.equalsPartialDirectory(d1c[i], d2c[i]) === false) {
        return false;
      }
    }
    return true;
  }

  static equalsFiles(m1: FileDTO[], m2: FileDTO[]): boolean {
    if (m1 === m2) {
      return true;
    }
    if (!m1 || !m2) {
      return false;
    }

    if (m1.length !== m2.length) {
      return false;
    }

    const fullPath = (m: FileDTO) => m.directory.path + '/' + m.directory.name + '/' + m.name;
    const m1c = m1.slice().sort((a, b) => fullPath(a).localeCompare(fullPath(b)));
    const m2c = m2.slice().sort((a, b) => fullPath(a).localeCompare(fullPath(b)));

    for (let i = 0; i < m1.length; ++i) {
      if (!ContentWrapperUtils.equalsMedia(m1c[i], m2c[i])) {
        return false;
      }
    }
    return true;
  }


  /**
   * Encodes a boolean list to a number: bit i is the i-th element, with an extra 1 bit above the last element
   * to keep the length of the list (e.g.: [true, false] -> 0b101).
   * Returns null if the list is too long to be stored in a safe integer.
   */
  static booleansToBitmask(list: boolean[]): number | null {
    if (list.length > ContentWrapperUtils.MAX_BITMASK_LENGTH) {
      return null;
    }
    let mask = Math.pow(2, list.length); // length marker. Bitwise operators are 32 bit only
    for (let i = 0; i < list.length; ++i) {
      if (list[i]) {
        mask += Math.pow(2, i);
      }
    }
    return mask;
  }

  static bitmaskToBooleans(mask: number): boolean[] {
    const list: boolean[] = [];
    while (mask > 1) {
      list.push(mask % 2 === 1);
      mask = Math.floor(mask / 2);
    }
    return list;
  }

  /**
   * availableParents travels as a bitmask over the network
   */
  private static packAvailableParents(dir: ParentDirectoryDTO): void {
    if (!Array.isArray(dir.availableParents)) {
      return;
    }
    const mask = ContentWrapperUtils.booleansToBitmask(dir.availableParents);
    if (mask !== null) {
      (dir as unknown as { availableParents: number }).availableParents = mask;
    }
  }

  private static unPackAvailableParents(dir: ParentDirectoryDTO): void {
    const packed = (dir as unknown as { availableParents: number | boolean[] }).availableParents;
    if (typeof packed === 'number') {
      dir.availableParents = ContentWrapperUtils.bitmaskToBooleans(packed);
    }
  }

  static pack(cwIn: ContentWrapper): PackedContentWrapper {
    const cw: PackedContentWrapper = {
      map: {
        faces: [], keywords: [], lens: [],
        camera: [], directories: []
      },
      reverseMap: {
        faces: new Map(), keywords: new Map(),
        lens: new Map(), camera: new Map(), directories: new Map()
      },
      ...cwIn
    };

    if (cw?.directory) {
      ContentWrapperUtils.packDirectory(cw, cw.directory);
      ContentWrapperUtils.packAvailableParents(cw.directory);
    } else if (cw.searchResult) {
      ContentWrapperUtils.packDirectory(cw, cw.searchResult, true);
    }

    // remove empty maps
    const map = cw.map as Partial<PackedContentWrapper['map']>;
    for (const k of Object.keys(map) as (keyof PackedContentWrapper['map'])[]) {
      if (map[k]?.length === 0) {
        delete map[k];
      }
    }

    delete cw.reverseMap;
    return cw;

  }

  static unpack(cwIn: PackedContentWrapper | null): ContentWrapper {
    const cw = {...cwIn} as PackedContentWrapper;
    if (!cw || cw.notModified) {
      return cw;
    }
    if (cw?.directory) {
      ContentWrapperUtils.unPackDirectory(cw, cw.directory);
      ContentWrapperUtils.unPackAvailableParents(cw.directory);
    } else if (cw.searchResult) {
      ContentWrapperUtils.unPackDirectory(cw, cw.searchResult, true);
    }
    delete (cw as Partial<PackedContentWrapper>).map;
    return cw;
  }

  public static build(
    directory: ParentDirectoryDTO | null = null,
    searchResult: SearchResultDTO | null = null,
    notModified?: boolean
  ) {
    const cw: ContentWrapper = {
      ...(directory && {directory}),
      ...(searchResult && {searchResult}),
      ...(notModified && {notModified}),
    };
    return cw;
  }


  private static directoryIndex(cw: PackedContentWrapper, directory: DirectoryPathDTO): number {
    const reverseMap = cw.reverseMap!.directories; // pack() sets it for the time of packing
    const key = directory.path + '/' + directory.name;
    let index = reverseMap.get(key);
    if (index === undefined) {
      index = cw.map.directories.length;
      reverseMap.set(key, index);
      cw.map.directories.push({path: directory.path, name: directory.name});
    }
    return index;
  }

  /**
   * Packs a media or a meta file. This runs for every listed media, so it builds new objects without the empty fields:
   * renaming and deleting the fields in place is several times slower.
   */
  private static packFile(cw: PackedContentWrapper, file: PackedFile, isSearchResult: boolean): PackedFile {
    const {id, directory, name, missingThumbnails, liveVideoPath, liveVideoInfo, metadata, ...rest} = file;
    const packed: PackedFile = Utils.removeNullOrEmptyObj(rest);
    if (isSearchResult) {
      // for gallery listing, photos belong to one directory, the client knows it
      packed.d = ContentWrapperUtils.directoryIndex(cw, directory!);
    }
    packed.n = name;
    if (isSet(missingThumbnails)) {
      packed.t = missingThumbnails;
    }
    if (isSet(liveVideoPath)) {
      packed.l = liveVideoPath;
    }
    if (isSet(liveVideoInfo)) {
      packed.li = Utils.removeNullOrEmptyObj(liveVideoInfo);
    }
    if (metadata) {
      packed.m = ContentWrapperUtils.packMetadata(cw, metadata, MediaDTOUtils.isVideo(file as FileDTO));
    }
    return packed;
  }

  private static packMetadata(cw: PackedContentWrapper, metadata: PackedMetadata, isVideo: boolean): PackedMetadata {
    const reverseMap = cw.reverseMap!; // pack() sets it for the time of packing
    const {
      size, fileSize, creationDate, creationDateOffset, rating, caption, title, faces, keywords, cameraData, positionData,
      bitRate, duration, ...rest
    } = metadata;
    const packed: PackedMetadata = Utils.removeNullOrEmptyObj(rest);
    packed.d = [size!.width, size!.height];
    if (isSet(fileSize)) {
      packed.s = fileSize;
    }
    packed.t = creationDate! / 1000; // skip millies
    const offset = creationDateOffset ? Utils.getOffsetMinutes(creationDateOffset) : undefined; // offset in minutes
    if (isSet(offset)) {
      packed.o = offset;
    }
    packField(metadata, packed, 'rating', 'r');
    packField(metadata, packed, 'title', 'h');
    if (keywords?.length) {
      packed.k = keywords.map(k => toIndex(cw.map.keywords, reverseMap.keywords, k));
    }

    if (positionData) {
      const p: PackedPositionData = {};
      if (positionData.country) {
        p.c = toIndex(cw.map.keywords, reverseMap.keywords, positionData.country);
      }
      if (positionData.city) {
        p.cy = toIndex(cw.map.keywords, reverseMap.keywords, positionData.city);
      }
      if (positionData.state) {
        p.s = toIndex(cw.map.keywords, reverseMap.keywords, positionData.state);
      }
      const gps = positionData.GPSData;
      if (gps && (isSet(gps.latitude) || isSet(gps.longitude))) {
        p.g = [gps.latitude, gps.longitude];
      }
      if (hasFields(p)) {
        packed.p = p;
      }
    }

    if (isVideo) {
      if (isSet(bitRate)) {
        packed.bitRate = bitRate;
      }
      if (isSet(duration)) {
        packed.duration = duration;
      }
      return packed;
    }

    packField(metadata, packed, 'caption', 'a');
    if (faces?.length) {
      packed.f = faces.map(({box, name}) => {
        const nameIndex = toIndex(cw.map.faces, reverseMap.faces, name);
        return box ? [box.top, box.left, box.height, box.width, nameIndex] : [nameIndex];
      });
    }
    if (cameraData) {
      const c: PackedCameraData = {};
      if (cameraData.lens) {
        c.l = toIndex(cw.map.lens, reverseMap.lens, cameraData.lens);
      }
      if (cameraData.make) {
        c.m = toIndex(cw.map.camera, reverseMap.camera, cameraData.make);
      }
      if (cameraData.model) {
        c.o = toIndex(cw.map.camera, reverseMap.camera, cameraData.model);
      }
      packField(cameraData, c, 'ISO', 'i');
      packField(cameraData, c, 'fStop', 's');
      packField(cameraData, c, 'exposure', 'e');
      packField(cameraData, c, 'focalLength', 'a');
      if (hasFields(c)) {
        packed.c = c;
      }
    }
    return packed;
  }

  private static packDirectory(cw: PackedContentWrapper, dirIn: DirectoryBaseDTO | SearchResultDTO, isSearchResult = false): void {
    const dir = dirIn as PackedDirectory;
    if (dir.cache?.cover) {
      dir.cache.cover.directory = {
        path: dir.cache.cover.directory.path,
        name: dir.cache.cover.directory.name,
      };

      // make sure that it is a different object as one of the photo in the media[]
      // as the next foreach would remove the directory
      dir.cache.cover = Utils.clone(dir.cache.cover);
    }

    const media = dir.media?.map(m => ContentWrapperUtils.packFile(cw, m, isSearchResult));
    delete dir.media; // added after the clean up below, as it is already clean

    if (dir.metaFile) {
      dir.metaFile = dir.metaFile.map(m => ContentWrapperUtils.packFile(cw, m, isSearchResult));
    }
    if (dir.directories) {
      for (const subDir of dir.directories) {
        // first remove the parent otherwise it will be a infinite recursion
        delete subDir.parent;
        ContentWrapperUtils.packDirectory(cw, subDir as DirectoryBaseDTO);
      }
    }

    // should not go to the client side
    delete dir.cache?.directory; // client know its directory
    delete dir.cache?.cover?.id;
    delete dir.cache?.id;
    delete dir.cache?.projectionKey; // client already knows its projectionKey
    delete dir.cache?.valid;

    Utils.removeNullOrEmptyObj(dir);
    if (media?.length) {
      dir.media = media;
    }
  }

  private static deMapify(cw: PackedContentWrapper, media: PackedFile, isSearchResult: boolean): void {
    if (isSearchResult) {
      media.directory = cw.map.directories[media.d!];
      delete media.d;
    }

    if (media.n) {
      media.name = media.n;
      delete media.n;
    }
    if (media.t) {
      media.missingThumbnails = media.t;
      delete media.t;
    }
    if (media.l) {
      media.liveVideoPath = media.l;
      delete media.l;
    }
    if (media.li) {
      media.liveVideoInfo = media.li;
      delete media.li;
    }

    if (media.m) {
      const metadata = media.m;
      media.metadata = metadata;
      delete media.m;

      metadata.size = {
        width: metadata.d![0],
        height: metadata.d![1],
      };
      delete metadata.d;


      if (typeof metadata.t !== 'undefined') {
        metadata.creationDate = metadata.t * 1000;
        delete metadata.t;
      }

      if (typeof metadata.o !== 'undefined') {
        metadata.creationDateOffset = Utils.getOffsetString(metadata.o);//convert offset from minutes to String
        delete metadata.o;
      }

      if (typeof metadata.r !== 'undefined') {
        metadata.rating = metadata.r;
        delete metadata.r;
      }

      if (typeof metadata.a !== 'undefined') {
        metadata.caption = metadata.a;
        delete metadata.a;
      }

      if (typeof metadata.h !== 'undefined') {
        metadata.title = metadata.h;
        delete metadata.h;
      }

      metadata.fileSize = metadata.s;
      delete metadata.s;


      if (metadata.f) {
        metadata.faces = metadata.f.map(boxArr => boxArr.length === 1 ? {name: cw.map.faces[boxArr[0]]} : ({
          box: {
            top: boxArr[0],
            left: boxArr[1],
            height: boxArr[2],
            width: boxArr[3],
          },
          name: cw.map.faces[boxArr[4]]
        }));
        delete metadata.f;
      }
      if (metadata.k) {
        metadata.keywords = metadata.k.map(k => cw.map.keywords[k]);
        delete metadata.k;
      }
      if (metadata.c) {
        const cameraData = metadata.c;
        metadata.cameraData = cameraData;
        delete metadata.c;

        if (typeof cameraData.l !== 'undefined') {
          cameraData.lens = cw.map.lens[cameraData.l];
          delete cameraData.l;
        }
        if (typeof cameraData.m !== 'undefined') {
          cameraData.make = cw.map.camera[cameraData.m];
          delete cameraData.m;
        }
        if (typeof cameraData.o !== 'undefined') {
          cameraData.model = cw.map.camera[cameraData.o];
          delete cameraData.o;
        }

        if (typeof cameraData.i !== 'undefined') {
          cameraData.ISO = cameraData.i;
          delete cameraData.i;
        }
        if (typeof cameraData.a !== 'undefined') {
          cameraData.focalLength = cameraData.a;
          delete cameraData.a;
        }
        if (typeof cameraData.e !== 'undefined') {
          cameraData.exposure = cameraData.e;
          delete cameraData.e;
        }
        if (typeof cameraData.s !== 'undefined') {
          cameraData.fStop = cameraData.s;
          delete cameraData.s;
        }

      }
      if (metadata.p) {
        const positionData = metadata.p;
        metadata.positionData = positionData;
        delete metadata.p;
        if (typeof positionData.c !== 'undefined') {
          positionData.country = cw.map.keywords[positionData.c];
          delete positionData.c;
        }
        if (typeof positionData.cy !== 'undefined') {
          positionData.city = cw.map.keywords[positionData.cy];
          delete positionData.cy;
        }
        if (typeof positionData.s !== 'undefined') {
          positionData.state = cw.map.keywords[positionData.s];
          delete positionData.s;
        }

        if (positionData.g) {
          positionData.GPSData =
            {
              latitude: positionData.g[0],
              longitude: positionData.g[1]
            };
          delete positionData.g;
        }
      }
    }

  }

  private static unPackMedia(cw: PackedContentWrapper, dir: DirectoryBaseDTO, media: MediaDTO[], isSearchResult: boolean): void {
// clean up media
    for (let i = 0; i < media.length; ++i) {
      const m = media[i];

      ContentWrapperUtils.deMapify(cw, m, isSearchResult);

      if (!isSearchResult) {
        m.directory = dir;
      }
    }
  }

  private static unPackDirectory(cw: PackedContentWrapper, dir: DirectoryBaseDTO | SearchResultDTO, isSearchResult = false): void {
    if (dir.media) {
      ContentWrapperUtils.unPackMedia(cw, dir as DirectoryBaseDTO, dir.media, isSearchResult);
    }

    if (dir.metaFile) {
      for (let i = 0; i < dir.metaFile.length; ++i) {
        if (!isSearchResult) {
          dir.metaFile[i].directory = dir as DirectoryBaseDTO;
        }
        ContentWrapperUtils.deMapify(cw, dir.metaFile[i], isSearchResult);
      }
    }
    if (dir.directories) {
      for (let i = 0; i < dir.directories.length; ++i) {
        ContentWrapperUtils.unPackDirectory(cw, dir.directories[i]);
        if (!isSearchResult) {
          dir.directories[i].parent = dir as DirectoryBaseDTO;
        }
      }
    }

  }
}
