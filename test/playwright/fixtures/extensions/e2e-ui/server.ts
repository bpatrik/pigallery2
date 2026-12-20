// The e2e extension, in TypeScript like a real one: the e2e run type-checks and transpiles it (see ../build.ts).
// No package.json, so nothing gets installed; its types and the two values it needs come from the app's sources
// (a real extension gets them from pigallery2-extension-kit).
// It has a form action (also in the lightbox's top bar), an action with its own element popup (client/note-popup.mts and its assets folder;
// also in the info panel), a client module (client/start.mts), an indicator (everywhere), a REST route and two media routes that the popup uses,
// a gallery action in the gallery navbar, on every gallery page, with its own element popup (client/page-popup.mts, for users),
// and two gallery sections with one element (client/folder-section.mts, for users): above the folders on every gallery page,
// and above the photos only in folders; and an info panel section (client/media-section.mts) after the file row of the test photo.
// On the tiles of the grid: a badge on every photo (client/tile-badge.mts, for users), and a layer while the test photo is hovered
// (client/tile-hover.mts).
// In the place of a video the browser can't play (the .mkv of 'extension actions/playback'): a player of a small test video in the lightbox, and a label
// on its tile (client/media-player.mts).
// And two pages with one element (client/timeline-page.mts): one with a tab (for users), so all e2e tests run with one more tab, and one for admins without.
// And it ranks a search: 'e2e-ranked' finds the wild photos, sorted by relevance.
// And it has a search term: 'e2e-similar:(wild animal)' finds two of the wild photos.
// And it has a job that remembers the names of the wild photos.
// Its buttons only show on the photos tagged 'e2e-extension-actions' ('extension actions' folder), so the other tests don't see them.
// The note handlers change nothing in the DB: they only remember their runs for the route. 'Mark' and 'Unmark' (lightbox and info panel)
// add and remove the keyword 'e2e-marked' in the DB, and reload the content.
import type {IExtensionObject} from '../../../../../src/backend/model/extension/IExtension';
import type {IClientSVGIconConfig, IMetadataFilter} from '../../../../../src/common/entities/extension/IClientUIConfig';
import {ExtensionError} from '../../../../../src/common/entities/extension/ExtensionError';
import {SearchQueryTypes} from '../../../../../src/common/entities/SearchQueryDTO';
import type {MediaPathsSearch, TextSearch} from '../../../../../src/common/entities/SearchQueryDTO';
import {UserRoles} from '../../../../../src/common/entities/UserDTO';
import type {NoteRun, PopupNote} from './client/types.mjs';

const KEYWORD = 'e2e-extension-actions';
const MARKED = 'e2e-marked';
const icon: IClientSVGIconConfig = {viewBox: '0 0 512 512', items: '<path d="M64 64h384v384H64z"/>'};
const onTestPhoto: IMetadataFilter[] = [{field: 'keywords', comparator: 'contains', value: KEYWORD}];
const escapeXml = (text: string): string => text.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

export const init = async (extension: IExtensionObject): Promise<void> => {
  const runs: NoteRun[] = [];

  extension.ui.addAction({
    id: 'note',
    label: 'Add a note',
    svgIcon: icon,
    target: 'media',
    placements: {mediaTile: {}, lightbox: {}},
    when: {media: 'photo', metadata: onTestPhoto},
    action: {
      form: {
        header: 'Add a note',
        body: 'The note is only remembered by the e2e extension.',
        submitLabel: 'Save note',
        customFields: [{id: 'note', label: 'Note', type: 'string', required: true, keepValue: true}]
      },
      invalidateDirectory: false,
      handler: ({media, data, user}) => {
        const note = String(data.customFields?.['note'] ?? '');
        if (note === 'fail') {
          throw new ExtensionError(422, 'The e2e extension refuses this note');
        }
        runs.push({user: user.name, media: media.name, note});
      }
    }
  });

  // the same with the extension's own popup: a client element
  const notePopup = extension.ui.addClientElement('client/note-popup.mjs');
  // its helper and stylesheet
  extension.ui.addClientAssets('client/assets');
  // a client module: runs when the app starts, it only marks the page
  extension.ui.addClientModule('client/start.mjs');
  extension.ui.addAction<PopupNote>({
    id: 'popup-note',
    label: 'Write a note',
    svgIcon: icon,
    target: 'media',
    placements: {mediaTile: {}, infoPanel: {}},
    when: {media: 'photo', metadata: onTestPhoto},
    action: {
      element: notePopup,
      invalidateDirectory: false,
      handler: ({media, data, user}) => {
        // it comes from the browser: check it
        if (typeof data?.note !== 'string') {
          throw new ExtensionError(400, 'No note');
        }
        if (data.note === 'fail') {
          throw new ExtensionError(422, 'The e2e extension refuses this note');
        }
        runs.push({user: user.name, media: media.name, note: data.note});
      }
    }
  });

  // visible to everyone who sees the photo, also to sharing links
  extension.ui.addAction({
    id: 'indicator',
    label: 'E2E indicator',
    svgIcon: icon,
    target: 'media',
    placements: {mediaTile: {show: 'always'}, lightbox: {smallScreen: 'topBar'}, infoPanel: {}},
    when: {metadata: onTestPhoto}
  });

  // a toggle: `when` shows the one that fits the keywords; after the reload the lightbox stays on the photo and shows the other one
  extension.ui.addAction({
    id: 'mark',
    label: 'Mark',
    svgIcon: icon,
    target: 'media',
    // in the info panel right after the keywords it changes
    placements: {lightbox: {}, infoPanel: {after: 'keywords'}},
    when: {media: 'photo', metadata: [...onTestPhoto, {field: 'keywords', comparator: '!contains', value: MARKED}]},
    action: {
      after: 'reloadContent',
      handler: async ({media, repository}) => {
        media.metadata.keywords = [...(media.metadata.keywords ?? []), MARKED];
        await repository.save(media);
      }
    }
  });
  extension.ui.addAction({
    id: 'unmark',
    label: 'Unmark',
    svgIcon: icon,
    target: 'media',
    placements: {lightbox: {}, infoPanel: {after: 'keywords'}},
    when: {media: 'photo', metadata: [...onTestPhoto, {field: 'keywords', comparator: 'contains', value: MARKED}]},
    action: {
      after: 'reloadContent',
      handler: async ({media, repository}) => {
        media.metadata.keywords = (media.metadata.keywords ?? []).filter(k => k !== MARKED);
        await repository.save(media);
      }
    }
  });

  // in the gallery navbar, on every page of it, so all e2e tests run with one more button there (layout on a phone);
  // not for sharing links (minRole User is the default)
  extension.ui.addAction<PopupNote>({
    id: 'page-note',
    label: 'Note the page',
    svgIcon: icon,
    target: 'gallery',
    placements: {galleryNavbar: {}},
    action: {
      element: extension.ui.addClientElement('client/page-popup.mjs'),
      handler: ({directory, data, user}) => {
        // it comes from the browser: check it
        if (typeof data?.note !== 'string') {
          throw new ExtensionError(400, 'No note');
        }
        runs.push({user: user.name, media: directory === null ? 'search' : 'folder:' + directory, note: data.note});
      }
    }
  });

  // one element, two sections; not for sharing links (minRole User is the default)
  const folderSection = extension.ui.addClientElement('client/folder-section.mjs');
  // on every gallery page, so all e2e tests run with a section above the folders (layout, scrolling)
  extension.ui.addSection({
    id: 'folder-info',
    element: folderSection,
    placements: {gallery: {position: 'aboveFolders'}}
  });
  // right above the photos, only in folders: not on the start page, nor on a search
  extension.ui.addSection({
    id: 'photos-info',
    element: folderSection,
    placements: {gallery: {position: 'abovePhotos', views: ['folder']}}
  });

  // one element in two places of the lightbox, only on the test photo (`when` applies there)
  const mediaSection = extension.ui.addClientElement('client/media-section.mjs');
  // in its info panel, after the file row
  extension.ui.addSection({
    id: 'media-info',
    element: mediaSection,
    placements: {infoPanel: {after: 'file'}},
    when: {media: 'photo', metadata: onTestPhoto}
  });
  // under the caption
  extension.ui.addSection({
    id: 'media-caption',
    element: mediaSection,
    placements: {lightbox: {position: 'caption'}},
    when: {media: 'photo', metadata: onTestPhoto}
  });

  // on the tiles: a badge on every photo, so all e2e tests run with elements on the tiles (scrolling, clicks through them to the photo)
  extension.ui.addSection({
    id: 'tile-badge',
    element: extension.ui.addClientElement('client/tile-badge.mjs'),
    placements: {mediaTile: {show: 'always'}},
    when: {media: 'photo'}
  });
  // and a layer over the test photo while it is hovered (`show: 'hover'` is the default)
  extension.ui.addSection({
    id: 'tile-hover',
    element: extension.ui.addClientElement('client/tile-hover.mjs'),
    placements: {mediaTile: {}},
    when: {metadata: onTestPhoto}
  });

  // shows the broken .mkv of 'extension actions/playback': only after the app's own video (or thumbnail) failed. Not the .mp4 there: the app's error stays
  extension.ui.addSection({
    id: 'media-player',
    element: extension.ui.addClientElement('client/media-player.mjs'),
    placements: {lightboxContent: {on: 'error'}, mediaTileContent: {on: 'error'}},
    when: {media: 'video', fileExtensions: ['mkv']}
  });

  // one element, two pages
  const timelinePage = extension.ui.addClientElement('client/timeline-page.mjs');
  extension.ui.addPage({id: 'timeline', element: timelinePage, navLink: {name: {en: 'E2E timeline'}}});
  extension.ui.addPage({id: 'admin-page', element: timelinePage, when: {minRole: UserRoles.Admin}});

  // the search 'e2e-ranked' finds nothing on its own: the extension adds the wild photos, with a relevance
  const relevance: Record<string, number> = {'wild-1.jpg': 0.1, 'wild-2.jpg': 0.9, 'wild-3.jpg': 0.5};
  extension.events.gallery.SearchManager.search.after(async ({input, output}) => {
    const [context, query] = input;
    if ((query as TextSearch).value === 'e2e-ranked') {
      const repository = extension.gallery.getMediaRepository(extension.gallery.getSession(context));
      const media = await repository.find(Object.keys(relevance).map(name => ({name})));
      media.forEach(m => m.relevance = relevance[m.name]);
      output.media.push(...media);
    }
    return output;
  });

  // only as the whole query, a real extension also looks into the lists of and / or
  extension.events.gallery.SearchManager.prepareQuery.after(async ({output}) =>
    (output as TextSearch).value === 'e2e-similar:(wild animal)'
      ? {type: SearchQueryTypes.media_paths, paths: ['wild-1.jpg', 'wild-3.jpg']} as MediaPathsSearch
      : output);

  // a job that only works on the wild photos
  const jobRuns: string[] = [];
  extension.jobs.addMediaJob({
    name: 'E2E wild photos / #1',
    description: 'Remembers the names of the wild photos.',
    media: 'photo',
    filter: batch => batch.filter(m => m.name in relevance),
    process: m => {
      jobRuns.push(m.name);
    }
  });
  extension.RESTApi.get.jsonResponse(['/job-runs'], UserRoles.Admin, (): string[] => jobRuns);

  extension.RESTApi.get.jsonResponse(['/runs'], UserRoles.User, (): NoteRun[] => runs);

  // media routes: the app checks that the user may see the media of the url (also a sharing link)
  extension.RESTApi.get.mediaJsonResponse(['/media-info/*mediaPath'], UserRoles.LimitedGuest, false, ({media}) =>
    ({name: media.name, folder: media.directory.name}));
  // a generated image for the media, e.g. for an <img src>
  extension.RESTApi.get.mediaRawResponse(['/badge/*mediaPath/:color'], UserRoles.LimitedGuest, ({media, params, res}) => {
    // from the url: check it before it goes into the SVG
    const color = params['color'];
    if (!/^[a-z]+$/.test(color)) {
      throw new ExtensionError(400, 'Unknown color');
    }
    res.type('image/svg+xml').send('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20">' +
      `<title>${escapeXml(media.name)}</title><rect width="40" height="20" fill="${color}"/></svg>`);
  });
};
