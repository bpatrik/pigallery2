import * as crypto from 'node:crypto';
import {constants as fsConstants, promises as fsp} from 'node:fs';
import * as path from 'node:path';
import sharp from 'sharp';
import {Metadata, Sharp, SharpOptions} from 'sharp';
import {Logger} from '../../Logger';
import {FFmpeg} from '../FFmpeg';
import {ExtensionDecorator} from '../extension/events/ExtensionDecorator';


sharp.cache(false);

export class PhotoWorker {
  private static videoRenderer: ((input: MediaRendererInput) => Promise<void>) | null = null;

  /**
   * Renders to a temporary file and renames it once it is complete:
   * a file at outPath is never half-written, also not after a crash.
   */
  public static async render(input: SvgRendererInput | MediaRendererInput): Promise<void> {
    const outPath = input.outPath;
    if (!outPath) {
      throw new Error('No output path to render to');
    }
    // Same folder, so the rename is atomic. Same extension, as ffmpeg picks the format by it.
    // The name is not a valid converted path, so the temp folder cleaning job deletes a leftover.
    const tmpPath = path.join(path.dirname(outPath), crypto.randomUUID() + '.part' + path.extname(outPath));
    try {
      // the input is a copy: the task queue finds the same tasks by comparing their input
      await PhotoWorker.renderByType({...input, outPath: tmpPath});
      try {
        await fsp.rename(tmpPath, outPath);
      } catch (e) {
        // Windows can't replace a file that is being read. If it exists, another render has already finished it.
        await fsp.access(outPath, fsConstants.R_OK).catch(() => {
          throw e;
        });
      }
    } finally {
      await fsp.rm(tmpPath, {force: true});
    }
  }

  private static renderByType(input: SvgRendererInput | MediaRendererInput): Promise<void> {
    if (input.type === ThumbnailSourceType.Photo) {
      return this.renderFromImage(input);
    }
    if (input.type === ThumbnailSourceType.Video) {
      return this.renderFromVideo(input as MediaRendererInput);
    }
    throw new Error('Unsupported media type to render thumbnail:' + String(input.type));
  }

  public static renderFromImage(input: SvgRendererInput | MediaRendererInput, dryRun = false): Promise<void> {
    return ImageRendererFactory.render(input, dryRun);
  }

  public static renderFromVideo(input: MediaRendererInput): Promise<void> {
    if (PhotoWorker.videoRenderer === null) {
      PhotoWorker.videoRenderer = VideoRendererFactory.build();
    }
    return PhotoWorker.videoRenderer(input);
  }
}

export enum ThumbnailSourceType {
  Photo = 1,
  Video = 2,
}

interface RendererInput {
  type: ThumbnailSourceType;
  size: number;
  makeSquare?: boolean;
  /** Where to render to. A temporary file: the app renames it to its final name once the rendering is done. */
  outPath?: string;
  quality: number;
  useLanczos3: boolean;
  cut?: {
    left: number;
    top: number;
    width: number;
    height: number;
  };
}

export interface MediaRendererInput extends RendererInput {
  mediaPath: string;
  smartSubsample: boolean;
  sharpOptions: SharpOptions;
  animate: boolean; // animates the output. Used for Gifs
}

export interface SvgRendererInput extends RendererInput {
  svgString: string;
}

export class VideoRendererFactory {
  public static build(): (input: MediaRendererInput) => Promise<void> {
    return async (input: MediaRendererInput): Promise<void> => {
      Logger.silly('[FFmpeg] rendering thumbnail: ' + input.mediaPath);
      const data = await FFmpeg.probe(input.mediaPath);

      let width = null;
      let height = null;
      for (const stream of data.streams) {
        if (stream.width && stream.height && !isNaN(stream.width) && !isNaN(stream.height)) {
          width = stream.width;
          height = stream.height;
          break;
        }
      }
      if (!width || !height || isNaN(width) || isNaN(height)) {
        throw new Error(`[FFmpeg] Can not read video dimension. Found: ${width}x${height}`);
      }
      const duration = parseFloat(data.format.duration ?? '');
      if (isNaN(duration)) {
        throw new Error('[FFmpeg] Can not read video duration: ' + input.mediaPath);
      }

      let scale: string;
      if (input.makeSquare === false) {
        // keeps the aspect ratio with an even size, and does not upscale
        scale = width < height
          ? 'scale=w=' + Math.min(input.size, width) + ':h=trunc(ow/a/2)*2'
          : 'scale=w=trunc(oh*a/2)*2:h=' + Math.min(input.size, height);
      } else {
        scale = 'scale=w=' + input.size + ':h=' + input.size;
      }
      if (!input.outPath) {
        throw new Error('[FFmpeg] No output path for the video thumbnail: ' + input.mediaPath);
      }

      await FFmpeg.run([
        '-ss', '' + (10 / 100) * duration, // frame at 10%
        '-i', input.mediaPath,
        '-y',
        '-vf', scale,
        '-frames:v', '1',
        '-qscale:v', '50',
        input.outPath
      ]);
    };
  }
}

export class ImageRendererFactory {

  @ExtensionDecorator(e => e.gallery.ImageRenderer.render)
  public static async render(input: MediaRendererInput | SvgRendererInput, dryRun = false): Promise<void> {

    let image: Sharp;
    if ((input as MediaRendererInput).mediaPath) {
      Logger.silly(
        '[SharpRenderer] rendering photo:' +
        (input as MediaRendererInput).mediaPath +
        ', size:' +
        input.size
      );
      image = sharp((input as MediaRendererInput).mediaPath, {
        failOnError: false,
        animated: (input as MediaRendererInput).animate, ...((input as MediaRendererInput).sharpOptions || {})
      });
    } else {
      const svg_buffer = Buffer.from((input as SvgRendererInput).svgString);
      image = sharp(svg_buffer, {density: 450});
    }
    image.rotate();
    const metadata: Metadata = await image.metadata();
    const kernel =
      input.useLanczos3 === true
        ? sharp.kernel.lanczos3
        : sharp.kernel.nearest;

    if (input.cut) {
      image.extract(input.cut);
    }
    if (input.makeSquare === false) {
      if (metadata.height > metadata.width) {
        image.resize(Math.min(input.size, metadata.width), null, {
          kernel,
        });
      } else {
        image.resize(null, Math.min(input.size, metadata.height), {
          kernel,
        });
      }
    } else {
      image.resize(input.size, input.size, {
        kernel,
        position: sharp.gravity.centre,
        fit: 'cover',
      });
    }
    let processedImg: sharp.Sharp;
    if ((input as MediaRendererInput).mediaPath) {
      processedImg = image.webp({
        effort: 6,
        quality: input.quality,
        smartSubsample: (input as MediaRendererInput).smartSubsample
      });
    } else {
      if (!(input as SvgRendererInput).svgString) {
        throw new Error('Nothing to render: neither mediaPath nor svgString is set');
      }
      processedImg = image.png({effort: 6, quality: input.quality});
    }
    // do not save to file
    if (dryRun) {
      await processedImg.toFormat('webp').toBuffer();
      return;
    }
    if (!input.outPath) {
      throw new Error('No output path to render to');
    }
    await processedImg.toFile(input.outPath);

  }
}
