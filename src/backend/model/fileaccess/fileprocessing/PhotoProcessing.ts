import * as path from 'node:path';
import {constants as fsConstants, promises as fsp} from 'node:fs';
import * as os from 'node:os';
import * as crypto from 'node:crypto';
import {ProjectPath} from '../../../ProjectPath';
import {Config} from '../../../../common/config/private/Config';
import {MediaRendererInput, PhotoWorker, SvgRendererInput, ThumbnailSourceType,} from '../PhotoWorker';
import {ITaskExecuter, TaskExecuter} from '../TaskExecuter';
import {FaceRegion, PhotoDTO} from '../../../../common/entities/PhotoDTO';
import {MediaDTO, MediaDTOUtils} from '../../../../common/entities/MediaDTO';
import {SupportedFormats} from '../../../../common/SupportedFormats';
import {PersonEntry} from '../../database/enitites/person/PersonEntry';
import {SVGIconConfig} from '../../../../common/config/public/ClientConfig';

export class PhotoProcessing {
  private static initDone = false;
  private static taskQueInstance: ITaskExecuter<MediaRendererInput | SvgRendererInput, void> | null = null;

  private static get taskQue(): ITaskExecuter<MediaRendererInput | SvgRendererInput, void> {
    if (!this.taskQueInstance) {
      throw new Error('PhotoProcessing is not initialized');
    }
    return this.taskQueInstance;
  }
  private static readonly CONVERTED_EXTENSION = '.webp';

  public static init(): void {
    if (this.initDone === true) {
      return;
    }

    Config.Media.Photo.concurrentThumbnailGenerations = Math.max(
      1,
      os.availableParallelism() - 1
    );

    if (Config.Media.Photo.concurrentThumbnailGenerationsLimit > 0) {
      Config.Media.Photo.concurrentThumbnailGenerations = Math.min(Config.Media.Photo.concurrentThumbnailGenerations, Config.Media.Photo.concurrentThumbnailGenerationsLimit);
    }

    this.taskQueInstance = new TaskExecuter(
      Config.Media.Photo.concurrentThumbnailGenerations,
      (input): Promise<void> => PhotoWorker.render(input)
    );

    this.initDone = true;
  }

  /**
   * The face region that the thumbnail of the person is cut out of.
   * Undefined if the person has no thumbnail: they are only on videos, or on photos without a face region.
   */
  public static getSampleFace(person: PersonEntry): FaceRegion | undefined {
    return person.cache.sampleRegion?.media.metadata.faces?.find(f => f.name === person.name && f.box);
  }

  public static async generatePersonThumbnail(
    person: PersonEntry
  ): Promise<string> {
    // load parameters
    const sampleRegion = person.cache.sampleRegion;
    const faceRegion = PhotoProcessing.getSampleFace(person);
    if (!sampleRegion || !faceRegion?.box) {
      throw new Error('No face region for person: ' + person.name);
    }
    const photo: PhotoDTO = sampleRegion.media;
    const mediaPath = path.join(
      ProjectPath.ImageFolder,
      photo.directory.path,
      photo.directory.name,
      photo.name
    );
    const size: number = Config.Media.Photo.personThumbnailSize;
    const box = faceRegion.box;
    // generate thumbnail path
    const thPath = PhotoProcessing.generatePersonThumbnailPath(
      mediaPath,
      faceRegion,
      size
    );

    // check if thumbnail already exist
    try {
      await fsp.access(thPath, fsConstants.R_OK);
      return thPath;
    } catch {
      // ignoring errors
    }

    const margin = {
      x: Math.round(
        box.width *
        Config.Media.Photo.personFaceMargin
      ),
      y: Math.round(
        box.height *
        Config.Media.Photo.personFaceMargin
      ),
    };
    const cut = {
      left: Math.round(
        Math.max(0, box.left - margin.x / 2)
      ),
      top: Math.round(
        Math.max(0, box.top - margin.y / 2)
      ),
      width: box.width + margin.x,
      height: box.height + margin.y,
    };
    cut.width = Math.min(
      cut.width,
      photo.metadata.size.width - cut.left
    );
    cut.height = Math.min(
      cut.height,
      photo.metadata.size.height - cut.top
    );

    // run on other thread
    const input = {
      type: ThumbnailSourceType.Photo,
      mediaPath,
      size,
      outPath: thPath,
      makeSquare: false,
      cut,
      useLanczos3: Config.Media.Photo.useLanczos3,
      quality: Config.Media.Photo.quality,
      smartSubsample: Config.Media.Photo.smartSubsample,
    } as MediaRendererInput;

    await fsp.mkdir(ProjectPath.FacesFolder, {recursive: true});
    await PhotoProcessing.taskQue.execute(input);
    return thPath;
  }

  public static generateConvertedPath(mediaPath: string, size: number): string {
    return path.join(
      PhotoProcessing.generateConvertedFolder(path.dirname(mediaPath)),
      PhotoProcessing.generateConvertedName(path.basename(mediaPath), size)
    );
  }

  /**
   * The folder of the converted files of a media folder
   */
  public static generateConvertedFolder(mediaFolder: string): string {
    return path.join(ProjectPath.TranscodedFolder, ProjectPath.getRelativePathToImages(mediaFolder));
  }

  /**
   * The name of the converted file in its folder
   */
  public static generateConvertedName(mediaName: string, size: number): string {
    const animated = Config.Media.Photo.animateGif && path.extname(mediaName).toLowerCase() == '.gif';
    return mediaName + '_' + size + 'q' + Config.Media.Photo.quality +
      (animated ? 'anim' : '') +
      (Config.Media.Photo.smartSubsample ? 'cs' : '') +
      PhotoProcessing.CONVERTED_EXTENSION;
  }

  public static generatePersonThumbnailPath(
    mediaPath: string,
    faceRegion: FaceRegion | undefined,
    size: number
  ): string {
    if (!faceRegion?.box) {
      throw new Error('No face region to generate a person thumbnail for: ' + mediaPath);
    }
    return path.join(
      ProjectPath.FacesFolder,
      crypto
        .createHash('md5')
        .update(
          mediaPath +
          '_' +
          faceRegion.name +
          '_' +
          faceRegion.box.left +
          '_' +
          faceRegion.box.top
        )
        .digest('hex') +
      '_' +
      size +
      '_' + Config.Media.Photo.personFaceMargin +
      PhotoProcessing.CONVERTED_EXTENSION
    );
  }

  /**
   * Tells if the path is valid with the current config
   * @param convertedPath
   */
  public static async isValidConvertedPath(
    convertedPath: string
  ): Promise<boolean> {
    const origFilePath = path.join(
      ProjectPath.ImageFolder,
      path.relative(
        ProjectPath.TranscodedFolder,
        convertedPath.substring(0, convertedPath.lastIndexOf('_'))
      )
    );

    if (path.extname(convertedPath) !== PhotoProcessing.CONVERTED_EXTENSION) {
      return false;
    }
    let nextIndex = convertedPath.lastIndexOf('_') + 1;

    const sizeStr = convertedPath.substring(
      nextIndex,
      convertedPath.lastIndexOf('q')
    );
    nextIndex = convertedPath.lastIndexOf('q') + 1;

    const size = parseInt(sizeStr, 10);

    if (
      (size + '').length !== sizeStr.length ||
      (Config.Media.Photo.thumbnailSizes.indexOf(size) === -1)
    ) {
      return false;
    }

    const qualityStr = convertedPath.substring(nextIndex,
      nextIndex + convertedPath.substring(nextIndex).search(/[A-Za-z]/)); // end of quality string

    const quality = parseInt(qualityStr, 10);

    if ((quality + '').length !== qualityStr.length ||
      quality !== Config.Media.Photo.quality) {
      return false;
    }


    nextIndex += qualityStr.length;


    const lowerExt = path.extname(origFilePath).toLowerCase();
    const shouldBeAnimated = Config.Media.Photo.animateGif && lowerExt == '.gif';
    if (shouldBeAnimated) {
      if (convertedPath.substring(
        nextIndex,
        nextIndex + 'anim'.length
      ) != 'anim') {
        return false;
      }
      nextIndex += 'anim'.length;
    }


    if (Config.Media.Photo.smartSubsample) {
      if (convertedPath.substring(
        nextIndex,
        nextIndex + 2
      ) != 'cs') {
        return false;
      }
      nextIndex += 2;
    }

    if (convertedPath.substring(
      nextIndex
    ).toLowerCase() !== path.extname(convertedPath)) {
      return false;
    }


    try {
      await fsp.access(origFilePath, fsConstants.R_OK);
    } catch {
      return false;
    }

    return true;
  }


  static async convertedPhotoExist(
    mediaPath: string,
    size: number
  ): Promise<boolean> {
    // generate thumbnail path
    const outPath = PhotoProcessing.generateConvertedPath(mediaPath, size);

    // check if file already exist
    try {
      await fsp.access(outPath, fsConstants.R_OK);
      return true;
    } catch {
      // ignoring errors
    }
    return false;
  }


  /**
   * The thumbnail of a photo or video of the gallery, generated if it is missing. Returns its absolute path.
   */
  public static async generateMediaThumbnail(media: MediaDTO, size: number): Promise<string> {
    return await PhotoProcessing.generateThumbnail(
      path.join(ProjectPath.ImageFolder, media.directory.path, media.directory.name, media.name),
      size,
      MediaDTOUtils.isPhoto(media) ? ThumbnailSourceType.Photo : ThumbnailSourceType.Video,
      false
    );
  }

  public static async generateThumbnail(
    mediaPath: string,
    size: number,
    sourceType: ThumbnailSourceType,
    makeSquare: boolean
  ): Promise<string> {
    // generate thumbnail path
    const outPath = PhotoProcessing.generateConvertedPath(mediaPath, size);

    // check if file already exist
    try {
      await fsp.access(outPath, fsConstants.R_OK);
      return outPath;
    } catch {
      // ignoring errors
    }

    // run on other thread
    const input = {
      type: sourceType,
      mediaPath,
      size,
      outPath,
      makeSquare,
      useLanczos3: Config.Media.Photo.useLanczos3,
      quality: Config.Media.Photo.quality,
      smartSubsample: Config.Media.Photo.smartSubsample,
      sharpOptions: Config.Media.Photo.sharpOptions,
      animate: Config.Media.Photo.animateGif
    } as MediaRendererInput;

    const outDir = path.dirname(outPath);

    await fsp.mkdir(outDir, {recursive: true});
    await this.taskQue.execute(input);
    return outPath;
  }

  public static isPhoto(fullPath: string): boolean {
    const extension = path.extname(fullPath).toLowerCase();
    return SupportedFormats.WithDots.Photos.indexOf(extension) !== -1;
  }

  public static async renderSVG(
    svgIcon: SVGIconConfig,
    outPath: string,
    color = '#000'
  ): Promise<string> {
    const size = 256;
    return this.renderSVGString(`<svg fill="${color}" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"
viewBox="${svgIcon.viewBox || '0 0 512 512'}">d="${svgIcon.items}</svg>`, size, outPath);
  }

  /**
   * Renders the svg to a size x size png. The file name gets the hash of the svg, so a changed svg is a new file.
   */
  public static async renderSVGString(
    svgString: string,
    size: number,
    outPath: string
  ): Promise<string> {
    const contentHash = crypto
      .createHash('md5')
      .update(svgString + size)
      .digest('hex')
      .substring(0, 8);

    // Update outPath to include hash
    const ext = path.extname(outPath);
    const baseName = path.basename(outPath, ext);
    const dir = path.dirname(outPath);
    const hashedOutPath = path.join(dir, `${baseName}_${contentHash}${ext}`);

    // check if the file already exists
    try {
      await fsp.access(hashedOutPath, fsConstants.R_OK);
      return hashedOutPath;
    } catch {
      // ignoring errors
    }

    // run on other thread
    const input = {
      type: ThumbnailSourceType.Photo,
      svgString,
      size: size,
      outPath: hashedOutPath,
      makeSquare: false,
      animate: false,
      useLanczos3: Config.Media.Photo.useLanczos3,
      quality: Config.Media.Photo.quality,
      smartSubsample: Config.Media.Photo.smartSubsample,
    } as SvgRendererInput;

    const outDir = path.dirname(hashedOutPath);

    await fsp.mkdir(outDir, {recursive: true});
    await this.taskQue.execute(input);
    return hashedOutPath;
  }

}

