import {MediaDTO} from '../../../common/entities/MediaDTO';
import {PhotoProcessing} from '../fileaccess/fileprocessing/PhotoProcessing';
import {Config} from '../../../common/config/private/Config';
import * as path from 'node:path';
import {QueryParams} from '../../../common/QueryParams';
import {DynamicConfig} from '../../../common/entities/DynamicConfig';

export interface MediaDTOWithThPath extends MediaDTO {
  thumbnailPath: string;
  thumbnailUrl: string;
}

export abstract class Messenger<C extends Record<string, unknown> = Record<string, unknown>> {

  public abstract get Name(): string;
  public readonly ConfigTemplate: DynamicConfig[]  = [];

  public async send(config: C, input: unknown) {
    if (Array.isArray(input) && input.length > 0
      && (input as MediaDTO[])[0]?.name
      && (input as MediaDTO[])[0]?.directory
      && (input as MediaDTO[])[0]?.metadata?.creationDate) {
      const media = input as MediaDTOWithThPath[];
      for (let i = 0; i < media.length; ++i) {
        media[i].thumbnailPath = await PhotoProcessing.generateMediaThumbnail(media[i], Config.Media.Photo.thumbnailSizes[0]);
        media[i].thumbnailUrl = Config.Server.getPublicUrl('/gallery/', encodeURIComponent(path.join(media[i].directory.path, media[i].directory.name))) +
          '?' + QueryParams.gallery.photo + '=' + encodeURIComponent(media[i].name);
      }
      return await this.sendMedia(config, media);
    }
    // TODO: implement other branches
    throw new Error('Not yet implemented');
  }

  protected abstract sendMedia(config: C, media: MediaDTOWithThPath[]): Promise<void> ;
}
