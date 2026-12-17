import * as path from 'node:path';
import * as fs from 'node:fs';
import {NextFunction, Request, Response} from 'express';
import {ErrorCodes, ErrorDTO} from '../../../common/entities/Error';
import {ContentWrapper} from '../../../common/entities/ContentWrapper';
import {DirectoryPathDTO, ParentDirectoryDTO, SubDirectoryDTO,} from '../../../common/entities/DirectoryDTO';
import {ProjectPath} from '../../ProjectPath';
import {Config} from '../../../common/config/private/Config';
import {ThumbnailSourceType} from '../../model/fileaccess/PhotoWorker';
import {MediaDTO} from '../../../common/entities/MediaDTO';
import {PhotoProcessing} from '../../model/fileaccess/fileprocessing/PhotoProcessing';
import {ServerTime} from '../ServerTimingMWs';
import {PersonEntry} from '../../model/database/enitites/person/PersonEntry';
import {RequestParams} from '../RequestParams';

export class ThumbnailGeneratorMWs {
  /**
   * From this many photos of a folder, its thumbnails are looked up by reading the thumbnail folder once
   * instead of checking every file. Reading it is cheap, except for a few photos of a huge folder.
   */
  private static readonly MIN_PHOTOS_TO_READ_FOLDER = 3;

  @ServerTime('2.th', 'Thumbnail decoration')
  public static async addThumbnailInformation(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (!req.resultPipe) {
      return next();
    }

    try {
      const cw: ContentWrapper = req.resultPipe;
      if (cw.notModified === true) {
        return next();
      }

      if (cw.directory) {
        await ThumbnailGeneratorMWs.addThInfoToDir(cw.directory);
      }
      if (cw.searchResult && cw.searchResult.media) {
        await ThumbnailGeneratorMWs.addThInfoToPhotos(cw.searchResult.media);
      }
    } catch (error) {
      console.error(error);
      return next(
        new ErrorDTO(
          ErrorCodes.INTERNAL,
          'error during postprocessing result (adding thumbnail info)',
          String(error)
        )
      );
    }

    return next();
  }

  public static addThumbnailInfoForPersons(
    req: Request,
    res: Response,
    next: NextFunction
  ): void {
    if (!req.resultPipe) {
      return next();
    }

    let erroredItem: PersonEntry | null = null;
    try {
      const size: number = Config.Media.Photo.personThumbnailSize;

      const persons: PersonEntry[] = req.resultPipe as PersonEntry[];

      for (const item of persons) {
        erroredItem = item;
        const sampleFace = PhotoProcessing.getSampleFace(item);
        if (!item.cache.sampleRegion || !sampleFace) {
          item.noThumbnail = true;
          continue;
        }
        // load parameters
        const mediaPath = path.join(
          ProjectPath.ImageFolder,
          item.cache.sampleRegion.media.directory.path,
          item.cache.sampleRegion.media.directory.name,
          item.cache.sampleRegion.media.name
        );

        // generate thumbnail path
        const thPath = PhotoProcessing.generatePersonThumbnailPath(
          mediaPath,
          sampleFace,
          size
        );

        item.missingThumbnail = !fs.existsSync(thPath);
      }
    } catch (error) {
      return next(
        new ErrorDTO(
          ErrorCodes.INTERNAL,
          `Error during postprocessing result: adding thumbnail info for persons. Failed on: person ${erroredItem?.name}, at ${erroredItem?.cache?.sampleRegion?.media?.name} `,
          String(error)
        )
      );
    }

    return next();
  }

  public static async generatePersonThumbnail(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    if (!req.resultPipe) {
      return next();
    }
    const person: PersonEntry = req.resultPipe as PersonEntry;
    if (!PhotoProcessing.getSampleFace(person)) {
      res.sendStatus(404);
      return;
    }
    try {
      req.resultPipe = await PhotoProcessing.generatePersonThumbnail(person);
      return next();
    } catch (error) {
      console.error(error);
      return next(
        new ErrorDTO(
          ErrorCodes.THUMBNAIL_GENERATION_ERROR,
          'Error during generating face thumbnail: ' + person.name,
          String(error)
        )
      );
    }
  }

  public static generateThumbnailFactory(
    sourceType: ThumbnailSourceType
  ): (req: Request, res: Response, next: NextFunction) => Promise<void> {
    return async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      if (!req.resultPipe) {
        return next();
      }

      // load parameters
      const mediaPath = req.resultPipe as string;
      let size: number =
        parseInt(RequestParams.get(req, 'size') ?? '', 10) ||
        Config.Media.Photo.thumbnailSizes[0];

      // validate size
      if (Config.Media.Photo.thumbnailSizes.indexOf(size) === -1) {
        size = Config.Media.Photo.thumbnailSizes[0];
      }

      try {
        req.resultPipe = await PhotoProcessing.generateThumbnail(
          mediaPath,
          size,
          sourceType,
          false
        );
        return next();
      } catch (error) {
        return next(
          new ErrorDTO(
            ErrorCodes.THUMBNAIL_GENERATION_ERROR,
            'Error during generating thumbnail: ' + RequestParams.get(req, 'mediaPath'),
            'Failed on ' + mediaPath + ': ' + String(error)
          )
        );
      }
    };
  }

  public static generateIconFactory(
    sourceType: ThumbnailSourceType
  ): (req: Request, res: Response, next: NextFunction) => Promise<void> {
    return async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      if (!req.resultPipe) {
        return next();
      }

      // load parameters
      const mediaPath = req.resultPipe as string;
      const size: number = Config.Media.Photo.iconSize;

      try {
        req.resultPipe = await PhotoProcessing.generateThumbnail(
          mediaPath,
          size,
          sourceType,
          true
        );
        return next();
      } catch (error) {
        return next(
          new ErrorDTO(
            ErrorCodes.THUMBNAIL_GENERATION_ERROR,
            'Error during generating thumbnail: ' + RequestParams.get(req, 'mediaPath'),
            'Failed on ' + mediaPath + ': ' + String(error)
          )
        );
      }
    };
  }

  private static async addThInfoToDir(
    directory: ParentDirectoryDTO | SubDirectoryDTO
  ): Promise<void> {
    const photos: MediaDTO[] = [...(directory.media ?? [])];
    if (directory.cache?.cover) {
      photos.push(directory.cache.cover);
    }
    await ThumbnailGeneratorMWs.addThInfoToPhotosOfDir(photos, directory);
  }

  private static async addThInfoToPhotos(photos: MediaDTO[]): Promise<void> {
    const directories = new Map<string, MediaDTO[]>();
    for (const photo of photos) {
      const key = photo.directory.path + '/' + photo.directory.name;
      const list = directories.get(key);
      if (list) {
        list.push(photo);
      } else {
        directories.set(key, [photo]);
      }
    }
    for (const list of directories.values()) {
      await ThumbnailGeneratorMWs.addThInfoToPhotosOfDir(list, list[0].directory);
    }
  }

  private static async addThInfoToPhotosOfDir(photos: MediaDTO[], directory: DirectoryPathDTO): Promise<void> {
    if (photos.length === 0) {
      return;
    }
    const thFolder = PhotoProcessing.generateConvertedFolder(
      path.join(ProjectPath.ImageFolder, directory.path, directory.name)
    );
    let exists = (file: string): boolean => fs.existsSync(path.join(thFolder, file));
    if (photos.length >= ThumbnailGeneratorMWs.MIN_PHOTOS_TO_READ_FOLDER) {
      // the folder does not exist until its first thumbnail is generated
      const files = new Set(await fs.promises.readdir(thFolder).catch((): string[] => []));
      exists = (file: string): boolean => files.has(file);
    }

    const sizes = Config.Media.Photo.generateThumbnailMapEntries();
    for (const photo of photos) {
      for (const {size, bit} of sizes) {
        if (!exists(PhotoProcessing.generateConvertedName(photo.name, size))) {
          // this is a bitwise operation
          photo.missingThumbnails = (photo.missingThumbnails ?? 0) + bit;
        }
      }
    }
  }
}
