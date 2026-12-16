import {IExtensionEvents} from '../IExtension';
import {ExtensionEvent} from '../../../../common/ExtensionEvent';
import {addMediaIds} from './ExtensionIndexingInput';

/**
 * The hook points of the core managers (see ExtensionDecorator), one set for the whole life of the app.
 * Extensions add their handlers through their extension object, which removes them again on unload.
 */
export const extensionEvents: IExtensionEvents = {
  gallery: {
    AlbumManager: {
      deleteAlbum: new ExtensionEvent()
    },
    MetadataLoader: {
      loadPhotoMetadata: new ExtensionEvent(),
      loadVideoMetadata: new ExtensionEvent()
    },
    SearchManager: {
      search: new ExtensionEvent()
    },
    CoverManager: {
      getCoverForDirectory: new ExtensionEvent(),
      getCoverForAlbum: new ExtensionEvent(),
    },
    ProjectedCacheManager: {
      invalidateDirectoryCache: new ExtensionEvent(),
      getCacheForDirectory: new ExtensionEvent()
    },
    IndexingManager: {
      directoryIndexed: new ExtensionEvent(addMediaIds)
    },
    DiskManager: {
      excludeDir: new ExtensionEvent(),
      scanDirectory: new ExtensionEvent()
    },
    ImageRenderer: {
      render: new ExtensionEvent()
    },
    VideoConverter: {
      convert: new ExtensionEvent()
    }
  }
};
