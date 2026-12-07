// A plain-JS extension for the e2e tests (no package.json, so nothing gets installed): a form action, an action
// with a custom element popup (client/note-popup.js and its assets folder), an indicator and a REST route. Its buttons only show on the photos tagged 'e2e-extension-actions' ('extension actions' folder),
// so the other tests don't see them. The handler changes nothing in the DB: it only remembers its runs for the route.

const KEYWORD = 'e2e-extension-actions';
const icon = {viewBox: '0 0 512 512', items: '<path d="M64 64h384v384H64z"/>'};
const onTestPhoto = [{field: 'keywords', comparator: 'contains', value: KEYWORD}];

// the extension kit's ExtensionError, without depending on the package
class ExtensionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.isExtensionError = true;
  }
}

module.exports.init = async (extension) => {
  const runs = [];

  extension.ui.addAction({
    id: 'note',
    label: 'Add a note',
    svgIcon: icon,
    target: 'media',
    placements: ['mediaTile'],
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
        const note = data.customFields && data.customFields.note;
        if (note === 'fail') {
          throw new ExtensionError(422, 'The e2e extension refuses this note');
        }
        runs.push({user: user.name, media: media.name, note});
      }
    }
  });

  // the same with the extension's own popup: a custom element of a client module
  extension.ui.addClientModule('client/note-popup.js');
  // its helper and stylesheet
  extension.ui.addClientAssets('client/assets');
  extension.ui.addAction({
    id: 'popup-note',
    label: 'Write a note',
    svgIcon: icon,
    target: 'media',
    placements: ['mediaTile'],
    when: {media: 'photo', metadata: onTestPhoto},
    action: {
      element: 'e2e-ui-note-popup',
      invalidateDirectory: false,
      handler: ({media, data, user}) => {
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
    placements: ['mediaTile'],
    alwaysVisible: true,
    when: {metadata: onTestPhoto}
  });

  extension.RESTApi.get.jsonResponse(['/runs'], 3 /* UserRoles.User */, () => runs);
};
