// The actions of extensions on the media tiles, in the lightbox and its info panel (#1318), with the e2e extension of test/playwright/fixtures/extensions/e2e-ui:
// a form action ('Add a note', for users), one with a custom element popup ('Write a note', for users)
// and an indicator (for everyone), all only on the photo of 'extension actions'; and a client module (client/start.mts, for users)
// that marks every page with the user it started for. The popup shows an image and data from the extension's media routes.
// Its gallery action ('Note the page', for users, with its own popup) is in the gallery navbar on every page of it.
// Its gallery sections (for users) show which page is open: above the folders on every gallery page, above the photos in folders;
// its media section (after the file row of the test photo's info panel, and under its caption) has a text field whose keys are its own.
// On the tiles: a badge on every photo (for users) with its own button on the test photo, and a layer while the test photo is hovered.
// In the place of a video that the browser can't play (the .mkv of 'extension actions/playback'): its own player in the lightbox, a label on the tile.
import {APIRequestContext, devices, expect, Locator, Page, test} from '@playwright/test';
import {
  ADMIN_SESSION, createDirectorySharingWithApi, deleteSharingsWithApi, expectApiOk, expectNoHorizontalScroll, loginWithUi, logoutWithUi, NORMAL_USER,
  notLoggedIn,
  trackPendingApiRequests
} from './helpers';

const DIR = 'extension actions';
const PHOTO = 'action photo.jpg';

const tile = (page: Page) => page.locator('app-gallery-grid-photo').filter({has: page.locator(`img[alt="${PHOTO}"]`)});
const noteButton = (page: Page) => tile(page).getByRole('button', {name: 'Add a note'});
const indicator = (page: Page) => tile(page).getByRole('img', {name: 'E2E indicator'});
const modal = (page: Page) => page.locator('app-extension-action-modal .modal');
const popupButton = (page: Page) => tile(page).getByRole('button', {name: 'Write a note'});
const notePopup = (page: Page) => modal(page).locator('e2e-ui-note-popup');
const START_MODULE = '/client/start.mjs';
const SECTION_MODULE = '/client/folder-section.mjs';
const startedFor = (page: Page) => page.locator('html[data-e2e-ui-started-for]');
const section = (page: Page) => page.locator('[data-extension-section="e2e-ui/folder-info"] e2e-ui-folder-section');
const sectionText = (page: Page) => section(page).locator('.where');
const photosSection = (page: Page) => page.locator('[data-extension-section="e2e-ui/photos-info"] e2e-ui-folder-section');
const tileBadge = (page: Page) => tile(page).locator('e2e-ui-tile-badge');
const tileBadgeButton = (page: Page) => tileBadge(page).getByRole('button', {name: 'E2E tile button'});
const tileHover = (page: Page) => tile(page).locator('e2e-ui-tile-hover');
const lightboxOpen = (page: Page): boolean => new URL(page.url()).searchParams.has('p');
// the element of a section (its tag in the light DOM) comes right before the element
const isBefore = (s: Locator, selector: string): Promise<boolean> => s.evaluate((e, sel) =>
  !!(e.compareDocumentPosition(document.querySelector(sel)!) & Node.DOCUMENT_POSITION_FOLLOWING), selector);
// the requests of client module files
const moduleRequests = (page: Page): string[] => {
  const urls: string[] = [];
  page.on('request', r => {
    if (r.url().includes('/ui/files/')) {
      urls.push(r.url());
    }
  });
  return urls;
};

const openDir = async (page: Page): Promise<void> => {
  await page.goto('/gallery/' + encodeURIComponent(DIR));
  await expect(tile(page)).toBeVisible();
};

const runs = async (page: Page): Promise<{ user: string, media: string, note: string }[]> => {
  const res = await page.request.get('/pgapi/extension/e2e-ui/runs');
  await expectApiOk(res, 'listing the runs');
  return (await res.json()).result;
};

test.describe('Extension actions', () => {

  test('Admin should run a form action, and see its error in the popup', async ({page}) => {
    await openDir(page);
    // the indicator is always visible, the action only on hover
    await expect(indicator(page)).toBeVisible();
    await expect(noteButton(page)).toHaveCount(0);
    await tile(page).hover();
    await noteButton(page).click();

    await expect(modal(page).locator('.modal-title')).toHaveText('Add a note');
    await expect(modal(page)).toContainText('The note is only remembered by the e2e extension.');
    await expect(modal(page)).toContainText(PHOTO);
    const save = modal(page).getByRole('button', {name: 'Save note'});
    const note = modal(page).getByLabel('Note');
    // the note is required
    await note.fill('');
    await expect(save).toBeDisabled();

    // an error of the extension keeps the popup open with its message
    await note.fill('fail');
    await save.click();
    await expect(modal(page).locator('.alert-danger')).toContainText('The e2e extension refuses this note');
    await expect(note).toHaveValue('fail');

    const text = 'Árvíztűrő note ' + Date.now();
    await note.fill(text);
    await save.click();
    await expect(modal(page)).toHaveCount(0);
    await expect(page.locator('app-toast-card').filter({hasText: 'Action completed successfully'})).toBeVisible();
    expect(await runs(page)).toContainEqual({user: 'admin', media: PHOTO, note: text});

    // keepValue: the next popup of the action starts with the last note
    await tile(page).hover();
    await noteButton(page).click();
    await expect(modal(page).getByLabel('Note')).toHaveValue(text);
    await page.keyboard.press('Escape');
    await expect(modal(page)).toHaveCount(0);
  });

  test('Admin should run an action with a custom element popup, and see its error', async ({page}) => {
    const allRequested = moduleRequests(page);
    // all but the client module and the elements of the sections (gallery and tiles), which load with the page
    const requested = (): string[] => allRequested.filter(u => !u.includes(START_MODULE) && !u.includes(SECTION_MODULE) && !u.includes('/client/tile-'));
    await openDir(page);
    await expect(startedFor(page)).toHaveAttribute('data-e2e-ui-started-for', 'admin');
    await tile(page).hover();
    // the popup's module loads with the first popup, not with the page
    expect(requested()).toEqual([]);
    await popupButton(page).click();

    await expect(modal(page).locator('.modal-title')).toHaveText('Write a note');
    // the element got the media in its context, and its helper and stylesheet from its assets folder
    await expect(notePopup(page).getByText('Media: ' + PHOTO)).toBeVisible();
    await expect(notePopup(page).locator('.media')).toHaveCSS('font-style', 'italic');
    // and the shared context: the user, the translated label (getByLabel below)
    await expect(notePopup(page).getByText('Signed in as admin')).toBeVisible();
    // the media routes, through context.api.mediaUrl and mediaPath
    const badge = notePopup(page).getByRole('img', {name: 'Badge'});
    await expect(badge).toHaveAttribute('src', /\/pgapi\/extension\/e2e-ui\/badge\/extension%20actions\/action%20photo\.jpg\/teal$/);
    await expect.poll(() => badge.evaluate((img: HTMLImageElement) => img.complete ? img.naturalWidth : 0)).toBe(40);
    await expect(notePopup(page).getByText('Folder: ' + DIR)).toBeVisible();
    const popupModule = (): string[] => requested().filter(u => u.includes('note-popup.mjs'));
    expect(popupModule()).toHaveLength(1);
    expect(requested().map(u => new URL(u).pathname.replace(/^.*\/ui\/files\//, '')).sort())
      .toEqual(['client/assets/note-popup.css', 'client/assets/texts.mjs', 'client/note-popup.mjs']);
    expect(popupModule()[0]).toMatch(/\/pgapi\/extension\/e2e-ui\/ui\/files\/client\/note-popup\.mjs\?v=\d+$/);
    const note = notePopup(page).getByLabel('Note');
    const save = notePopup(page).getByRole('button', {name: 'Save the note'});

    // an error keeps the popup open: the app shows it, and the element's submit() rejects with it
    await note.fill('fail');
    await save.click();
    await expect(modal(page).locator('.alert-danger')).toContainText('The e2e extension refuses this note');
    await expect(notePopup(page).getByRole('alert')).toHaveText('The popup got: The e2e extension refuses this note');

    const text = 'Árvíztűrő popup note ' + Date.now();
    await note.fill(text);
    await save.click();
    await expect(modal(page)).toHaveCount(0);
    expect(await runs(page)).toContainEqual({user: 'admin', media: PHOTO, note: text});

    // the element can close the popup; the module is not loaded again
    await tile(page).hover();
    await popupButton(page).click();
    // it suggests the earlier notes from the extension's own route (through context.api)
    await expect(notePopup(page).locator(`datalist option[value="${text}"]`)).toHaveCount(1);
    await notePopup(page).getByRole('button', {name: 'Cancel'}).click();
    await expect(modal(page)).toHaveCount(0);
    expect(popupModule()).toHaveLength(1);
  });

  test('Admin should run a gallery action from the gallery navbar on the open folder or search, with its element popup', async ({page}) => {
    const pageNote = page.locator('app-gallery-navbar').getByRole('button', {name: 'Note the page'});
    const pagePopup = modal(page).locator('e2e-ui-page-popup');

    // on the start page, left of the app's own buttons
    await page.goto('/gallery/');
    await expect(pageNote).toBeVisible();
    expect(await isBefore(pageNote, 'app-gallery-navbar a[href*="/gallery/zip/"]')).toBe(true);
    await pageNote.click();
    await expect(modal(page).locator('.modal-title')).toHaveText('Note the page');
    // the element got the page: its media, folders and other files
    await expect(pagePopup.locator('.where')).toHaveText(/^Start page: \d+ media, \d+ folders$/);
    await expect(pagePopup.locator('.other-files')).toContainText('index.md');
    await expect(pagePopup.locator('.other-files')).toContainText('SF- LA flight.gpx');
    await pagePopup.getByRole('button', {name: 'Cancel'}).click();
    await expect(modal(page)).toHaveCount(0);

    // in a folder it runs on that folder
    await openDir(page);
    await pageNote.click();
    await expect(pagePopup.locator('.where')).toHaveText('Folder ' + DIR + ': 1 media, 2 folders');
    const folderNote = 'Árvíztűrő folder note ' + Date.now();
    await pagePopup.getByLabel('Page note').fill(folderNote);
    await pagePopup.getByRole('button', {name: 'Save the page note'}).click();
    await expect(modal(page)).toHaveCount(0);
    expect(await runs(page)).toContainEqual({user: 'admin', media: 'folder:' + DIR, note: folderNote});

    // and on a search
    await page.goto('/search/' + encodeURIComponent('wild'));
    await expect(page.locator('app-gallery-grid-photo').first()).toBeVisible();
    await pageNote.click();
    await expect(pagePopup.locator('.where')).toHaveText(/^Search: [1-9]\d* media/);
    const searchNote = 'search note ' + Date.now();
    await pagePopup.getByLabel('Page note').fill(searchNote);
    await pagePopup.getByRole('button', {name: 'Save the page note'}).click();
    await expect(modal(page)).toHaveCount(0);
    expect(await runs(page)).toContainEqual({user: 'admin', media: 'search', note: searchNote});
  });

  test('Admin should see the sections of the gallery in their places, following the page that is open', async ({page}) => {
    await page.goto('/gallery/');
    await expect(sectionText(page)).toHaveText(/^E2E section: Start page, \d+ media$/);
    // above the folders, in the light DOM of the page (its content in its Shadow DOM)
    expect(await isBefore(section(page), 'app-gallery-directories')).toBe(true);
    // the one above the photos is only for folders
    await expect(photosSection(page)).toHaveCount(0);

    await page.locator('app-gallery-directory').filter({hasText: DIR}).click();
    await expect(sectionText(page)).toHaveText('E2E section: Folder ' + DIR + ', 1 media');
    // in a folder both show, with the same element
    await expect(photosSection(page).locator('.where')).toHaveText('E2E section: Folder ' + DIR + ', 1 media');
    expect(await isBefore(photosSection(page), 'app-gallery-grid')).toBe(true);
    expect(await isBefore(photosSection(page), 'app-gallery-directories')).toBe(false);

    await page.goto('/search/big_ben');
    await expect(sectionText(page)).toHaveText(/^E2E section: Search, [1-9]\d* media$/);
    await expect(photosSection(page)).toHaveCount(0);
  });

  test('Admin should see the sections of the tiles: the badge always, the layer only while hovered, both letting the clicks through', async ({page}) => {
    await openDir(page);
    await expect(tileBadge(page).locator('.label')).toHaveText('E2E tile, marked: no');
    await expect(tileBadge(page)).toHaveAttribute('data-place', 'mediaTile');
    // the grid has no font size (no gaps between the tiles): the elements get the page's, so their em sizes work
    await expect(tileBadge(page)).toHaveCSS('font-size', '16px');
    await expect(tileHover(page)).toHaveCount(0);

    await tile(page).hover();
    await expect(tileHover(page).locator('.what')).toHaveText('E2E hover: ' + PHOTO);
    // the buttons of the tile are above the layers, and work
    await noteButton(page).click();
    await expect(modal(page).locator('.modal-title')).toHaveText('Add a note');
    await page.keyboard.press('Escape');
    await expect(modal(page)).toHaveCount(0);

    // a click on the element's own button is its own: the photo doesn't open
    await tileBadgeButton(page).click();
    await expect(tileBadge(page)).toHaveAttribute('data-clicks', '1');
    expect(lightboxOpen(page)).toBe(false);

    // the mouse leaves: the layer goes (after the delay of the info bar), the badge stays
    await page.mouse.move(0, 0);
    await expect(tileHover(page)).toHaveCount(0);
    await expect(tileBadge(page)).toBeVisible();

    // a click on the badge (with the hover layer over the photo again) goes through both: the photo opens
    const label = (await tileBadge(page).locator('.label').boundingBox())!;
    await page.mouse.move(label.x + label.width / 2, label.y + label.height / 2);
    await expect(tileHover(page)).toBeVisible();
    await page.mouse.down();
    await page.mouse.up();
    await expect.poll(() => lightboxOpen(page), {message: 'the lightbox opened'}).toBe(true);
  });

  test.describe('on a phone', () => {
    // like the mobile project: a touch screen, without hover
    const {viewport, userAgent, deviceScaleFactor, isMobile, hasTouch} = devices['Pixel 7'];
    test.use({viewport, userAgent, deviceScaleFactor, isMobile, hasTouch});

    test('Admin should see the badge on the tiles, but no hover layer, and open the photo with a tap through the badge', async ({page}) => {
      await openDir(page);
      await expect(tileBadge(page).locator('.label')).toHaveText('E2E tile, marked: no');
      // the element's own button takes the tap
      await tileBadgeButton(page).tap();
      await expect(tileBadge(page)).toHaveAttribute('data-clicks', '1');
      expect(lightboxOpen(page)).toBe(false);
      // a tap is no hover: the tile never learns that the finger left
      await expect(tileHover(page)).toHaveCount(0);

      await tile(page).locator('.photo-link').tap();
      await expect.poll(() => lightboxOpen(page), {message: 'the lightbox opened'}).toBe(true);
      await expect(page.locator('app-gallery-lightbox-media img')).toBeVisible();
      await expect(tileHover(page)).toHaveCount(0);
    });
  });

  test('Admin should see the photos that an extension adds to a search, the best match first', async ({page}) => {
    const sortingButton = page.locator('app-gallery-navbar #button-alignment');
    const sortings = page.locator('#sorting-dropdown .sorting-grouping-item');
    const photos = (): Promise<(string | null)[]> =>
      page.locator('app-gallery-grid .photo-link > img').evaluateAll(list => list.map(i => i.getAttribute('alt')));

    await page.goto('/search/e2e-ranked');
    await expect.poll(photos).toEqual(['wild-2.jpg', 'wild-3.jpg', 'wild-1.jpg']);
    await expect(page.locator('app-gallery-grid .group-header')).toHaveText(['90% - 100%', '50% - 60%', '10% - 20%']);
    // sorting and grouping by relevance is the default there
    await expect(sortingButton).toHaveClass(/\bbtn-outline-secondary\b/);
    await sortingButton.click();
    await expect(sortings.filter({hasText: 'relevance'})).toHaveClass([/\bactive\b/, /\bactive\b/]);
    // the user can still choose another one
    await sortings.filter({hasText: 'name'}).first().click();
    await sortings.filter({hasText: 'ascending'}).first().click();
    await expect.poll(photos).toEqual(['wild-1.jpg', 'wild-2.jpg', 'wild-3.jpg']);

    // a search without relevance does not offer it
    await page.goto('/search/wild');
    await expect.poll(photos).toHaveLength(3);
    await sortingButton.click();
    await expect(sortings.filter({hasText: 'name'}).first()).toBeVisible();
    await expect(sortings.filter({hasText: 'relevance'})).toHaveCount(0);
  });

  test('Admin should search with the search term of an extension, and see it as typed', async ({page}) => {
    const term = 'e2e-similar:(wild animal)';
    await page.goto('/gallery/');
    const box = page.locator('app-gallery-search-field-base input').first();
    await box.fill(term);
    await box.press('Enter');
    await expect(page).toHaveURL(/\/search\//);
    await expect(page.locator('app-gallery-grid .photo-link > img')).toHaveCount(2);
    // the text comes from the url after a reload
    await page.reload();
    await expect(page.locator('app-gallery-grid .photo-link > img')).toHaveCount(2);
    await expect(box).toHaveValue(term);
    await expect(page.getByText('any-text')).toHaveCount(0);
  });

  test('Admin should get the search term of an extension suggested', async ({page}) => {
    await page.goto('/gallery/');
    const box = page.locator('app-gallery-search-field-base input').first();
    await box.pressSequentially('e2e-sim');
    const suggestion = page.getByRole('option', {name: 'e2e-similar:('});
    await expect(suggestion).toBeVisible();
    await suggestion.click();
    // only filled in: the term is not complete yet
    await expect(box).toHaveValue('e2e-similar:(');
    await expect(page).toHaveURL(/\/gallery/);
    // the field has the focus again
    await page.keyboard.type('wild animal)');
    await expect(box).toHaveValue('e2e-similar:(wild animal)');
    await page.keyboard.press('Enter');
    await expect(page.locator('app-gallery-grid .photo-link > img')).toHaveCount(2);
  });

  test('Other photos should not get the buttons', async ({page}) => {
    await page.goto('/gallery/');
    await expect(page.locator('app-gallery-grid-photo').first()).toBeVisible();
    await page.locator('app-gallery-grid-photo').first().hover();
    await expect(page.locator('app-gallery-grid-photo .media-button')).toHaveCount(0);
  });

  test.describe('after logging in', () => {
    test.use(notLoggedIn);

    // the login page got no actions or modules; the app loads them after the login, without reloading the page
    test('User should get the actions of their role', async ({page}) => {
      const requested = moduleRequests(page);
      const pendingApiRequests = trackPendingApiRequests(page);
      await loginWithUi(page);
      const folder = page.locator('app-gallery-directory').filter({hasText: DIR});
      await folder.click();
      await expect(tile(page)).toBeVisible();
      await tile(page).hover();
      await expect(noteButton(page)).toBeVisible();
      // the client module ran after the login, once
      await expect(startedFor(page)).toHaveAttribute('data-e2e-ui-started-for', 'admin');
      expect(requested.filter(u => u.includes(START_MODULE))).toHaveLength(1);

      // its code can't be unloaded: when a user with another role logs in, the page reloads, and the module starts again for them
      // (logged in on the login page the app shows, as loginWithUi() would open a new page)
      // a response to a request sent before the logout (e.g. a thumbnail the busy server is still generating in a full run)
      // would log the user back in, and the next login would fail as already logged in (#1368): wait for them
      await expect.poll(pendingApiRequests, {message: 'pending API requests', timeout: 15000}).toBe(0);
      await logoutWithUi(page);
      await expect(page).toHaveURL(/\/login/);
      await page.locator('#username').fill(NORMAL_USER.name);
      await page.locator('#password').fill(NORMAL_USER.password);
      const login = page.waitForResponse(res => new URL(res.url()).pathname === '/pgapi/user/login');
      await page.locator('.col-sm-12 > .btn').click();
      // the page reloads right after the answer: its body may be gone
      expect((await login).ok(), 'login').toBe(true);
      // the module sets the mark only when it is imported: only a new page imports it again
      await expect(startedFor(page)).toHaveAttribute('data-e2e-ui-started-for', NORMAL_USER.name, {timeout: 15000});
      expect(requested.filter(u => u.includes(START_MODULE))).toHaveLength(2);
    });
  });

  test.describe('in a sharing', () => {
    test.use(notLoggedIn);
    let admin: APIRequestContext;
    let sharingKey: string;

    test.beforeEach(async ({playwright, baseURL}) => {
      admin = await playwright.request.newContext({baseURL, storageState: ADMIN_SESSION});
      sharingKey = (await createDirectorySharingWithApi(admin, DIR)).sharingKey;
    });

    test.afterEach(async () => {
      await deleteSharingsWithApi(admin, [sharingKey]);
      await admin.dispose();
    });

    // a sharing link is a LimitedGuest: it sees the indicator, but not the action that needs a user
    test('Guest should only see the actions of their role', async ({page}) => {
      const requested = moduleRequests(page);
      await page.goto('/share/' + sharingKey);
      await expect(tile(page)).toBeVisible();
      await expect(indicator(page)).toBeVisible();
      await tile(page).hover();
      await expect(noteButton(page)).toHaveCount(0);
      await expect(popupButton(page)).toHaveCount(0);
      // nor the gallery action, which is for users
      await expect(page.locator('app-gallery-navbar').getByRole('button', {name: 'Note the page'})).toHaveCount(0);
      // nor the sections, which are for users: in the gallery and on the tiles
      await expect(page.locator('e2e-ui-folder-section')).toHaveCount(0);
      await expect(page.locator('app-extension-tile-sections')).toHaveCount(0);

      const res = await page.request.get('/pgapi/extensions/ui-config');
      await expectApiOk(res, 'getting the UI config');
      const configs = (await res.json()).result as { actions: { id: string }[], sections: unknown[], modules: unknown[] }[];
      expect(configs.flatMap(e => e.actions.map(a => a.id))).toEqual(['indicator']);
      expect(configs.flatMap(e => e.sections)).toEqual([]);
      // nor the client module of the popup it can't open
      expect(configs.flatMap(e => e.modules)).toEqual([]);
      expect(requested).toEqual([]);
      expect((await page.request.get('/pgapi/extension/e2e-ui/ui/files/client/note-popup.mjs')).status()).toBe(404);
      // the server refuses the action too
      const run = await page.request.post('/pgapi/extension/e2e-ui/ui/action/note', {data: {items: [DIR + '/' + PHOTO], data: {}}});
      expect(run.status()).toBe(403);
    });

    test('Guest should only reach the media routes of the media in the sharing', async ({page}) => {
      await page.goto('/share/' + sharingKey);
      await expect(tile(page)).toBeVisible();
      const info = await page.request.get('/pgapi/extension/e2e-ui/media-info/' + encodeURIComponent(DIR) + '/' + encodeURIComponent(PHOTO));
      await expectApiOk(info, 'getting the media info');
      expect((await info.json()).result).toEqual({name: PHOTO, folder: DIR});
      const badge = await page.request.get('/pgapi/extension/e2e-ui/badge/' + encodeURIComponent(DIR) + '/' + encodeURIComponent(PHOTO) + '/teal');
      expect(badge.status()).toBe(200);
      expect(badge.headers()['content-type']).toContain('image/svg+xml');
      // a photo outside the sharing is like a missing one
      expect((await page.request.get('/pgapi/extension/e2e-ui/media-info/wild-1.jpg')).status()).toBe(404);
      expect((await page.request.get('/pgapi/extension/e2e-ui/badge/wild-1.jpg/teal')).status()).toBe(404);
    });
  });

  // the same actions in the lightbox's top bar and its info panel; the phone's menu is in lightbox.spec.ts
  test.describe('in the lightbox', () => {
    const topBar = (page: Page) => page.locator('app-lightbox-controls .controls-top');
    const infoPanel = (page: Page) => page.locator('app-info-panel');
    const shownPhoto = (page: Page): string | null => new URL(page.url()).searchParams.get('p');
    const openLightbox = async (page: Page): Promise<void> => {
      await openDir(page);
      await tile(page).locator('.photo-link').click();
      await expect(topBar(page).getByRole('button', {name: 'Add a note'})).toBeVisible();
    };

    test('Admin should run the actions of the top bar and the info panel, with the popup over the lightbox', async ({page}) => {
      await openLightbox(page);
      // each only where it asked to be
      await expect(topBar(page).getByRole('img', {name: 'E2E indicator'})).toBeVisible();
      await expect(topBar(page).getByRole('button', {name: 'Write a note'})).toHaveCount(0);

      await topBar(page).getByRole('button', {name: 'Add a note'}).click();
      await expect(modal(page).locator('.modal-title')).toHaveText('Add a note');
      // the keys are the popup's: typing 'i' or 'f' doesn't open the info panel or full screen
      const note = modal(page).getByLabel('Note');
      await note.fill('');
      await note.pressSequentially('if');
      await expect(note).toHaveValue('if');
      await expect(infoPanel(page)).toHaveCount(0);
      // Escape closes only the popup
      await page.keyboard.press('Escape');
      await expect(modal(page)).toHaveCount(0);
      await expect(topBar(page)).toBeVisible();

      await topBar(page).getByRole('button', {name: 'Add a note'}).click();
      const text = 'Lightbox note ' + Date.now();
      await modal(page).getByLabel('Note').fill(text);
      // a click on it would fail if the lightbox covered the popup
      await modal(page).getByRole('button', {name: 'Save note'}).click();
      await expect(modal(page)).toHaveCount(0);
      expect(await runs(page)).toContainEqual({user: 'admin', media: PHOTO, note: text});
      await expect(topBar(page)).toBeVisible();
      expect(shownPhoto(page)).toBe(PHOTO);

      // the info panel shows its buttons with their labels
      await page.keyboard.press('i');
      await expect(infoPanel(page).getByText('E2E indicator')).toBeVisible();
      await expect(infoPanel(page).getByRole('button', {name: 'Add a note'})).toHaveCount(0);
      await infoPanel(page).getByRole('button', {name: 'Write a note'}).click();
      await expect(notePopup(page).getByText('Media: ' + PHOTO)).toBeVisible();
      await notePopup(page).getByRole('button', {name: 'Cancel'}).click();
      await expect(modal(page)).toHaveCount(0);
      await expect(infoPanel(page)).toBeVisible();
    });

    test('Admin should stay on the photo after an action that reloads the content, and see the buttons of its new data', async ({page}) => {
      await openLightbox(page);
      // the same section under the caption, with the photo
      const caption = page.locator('app-lightbox-controls .controls-bottom-left-title [data-extension-section="e2e-ui/media-caption"] e2e-ui-media-section');
      await expect(caption.locator('.what')).toHaveText('E2E media section: ' + PHOTO + ', marked: no');
      await expect(caption).toHaveAttribute('data-place', 'lightbox');
      await page.keyboard.press('i');
      const marked = infoPanel(page).locator('.keywords').getByText('e2e-marked');

      // the section of the info panel: right after the file row, with the photo and its thumbnail
      const section = infoPanel(page).locator('[data-info-row="file"] + app-extension-info-panel-place e2e-ui-media-section');
      await expect(section.locator('.what')).toHaveText('E2E media section: ' + PHOTO + ', marked: no');
      await expect(section).toHaveAttribute('data-place', 'infoPanel');
      await expect.poll(() => section.locator('.thumbnail').evaluate((img: HTMLImageElement) => img.complete ? img.naturalWidth : 0)).toBeGreaterThan(0);
      // the keys typed into its field are its own: no lightbox shortcut (i closes the panel, f goes full screen, arrows page)
      const field = section.getByLabel('E2E section field');
      await field.click();
      await page.keyboard.type('fix');
      await page.keyboard.press('ArrowLeft');
      await expect(field).toHaveValue('fix');
      await expect(infoPanel(page)).toBeVisible();
      expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
      expect(shownPhoto(page)).toBe(PHOTO);

      await topBar(page).getByRole('button', {name: 'Mark', exact: true}).click();
      await expect(page.locator('app-toast-card').filter({hasText: 'Action completed successfully'})).toBeVisible();
      // `when` sees the new keyword: the other button of the toggle shows, in both places
      await expect(topBar(page).getByRole('button', {name: 'Unmark'})).toBeVisible();
      await expect(topBar(page).getByRole('button', {name: 'Mark', exact: true})).toHaveCount(0);
      // right after the keywords (`infoPanel: {after: 'keywords'}`), not at the top with the other buttons
      await expect(infoPanel(page).locator('[data-info-row="keywords"] + app-extension-info-panel-place')
        .getByRole('button', {name: 'Unmark'})).toBeVisible();
      await expect(marked).toBeVisible();
      expect(shownPhoto(page)).toBe(PHOTO);
      // the section got the new data through onChange: the same element, its field keeps what was typed
      await expect(section.locator('.what')).toHaveText('E2E media section: ' + PHOTO + ', marked: yes');
      await expect(field).toHaveValue('fix');
      await expect(caption.locator('.what')).toHaveText('E2E media section: ' + PHOTO + ', marked: yes');
      // the tile behind the lightbox got drawn again with the new data, and a new element
      await expect(tileBadge(page).locator('.label')).toHaveText('E2E tile, marked: yes');

      // back as it was, for the other tests
      await infoPanel(page).getByRole('button', {name: 'Unmark'}).click();
      await expect(topBar(page).getByRole('button', {name: 'Mark', exact: true})).toBeVisible();
      await expect(marked).toHaveCount(0);
      expect(shownPhoto(page)).toBe(PHOTO);
      await expect(tileBadge(page).locator('.label')).toHaveText('E2E tile, marked: no');
    });
  });

  // the broken videos of 'extension actions/playback': the extension shows the .mkv after the browser failed, the app's error stays for the .mp4
  test.describe('in the place of the media', () => {
    const PLAYBACK = '/gallery/' + encodeURIComponent(DIR + '/playback');
    const lightboxPlayer = (page: Page) => page.locator('app-gallery-lightbox-media app-extension-media-content e2e-ui-media-player');
    const videoError = (page: Page) => page.locator('app-gallery-lightbox').getByText('Error during loading the video.');
    const playerVideo = (page: Page) => lightboxPlayer(page).locator('video');
    const paused = (page: Page): Promise<boolean> => playerVideo(page).evaluate((v: HTMLVideoElement) => v.paused);

    test('Admin should see the extension play a video the browser can\'t, driven by the lightbox\'s controls', async ({page}) => {
      await page.goto(PLAYBACK + '?p=unplayable.mkv');
      await expect(lightboxPlayer(page)).toHaveAttribute('data-place', 'lightboxContent');
      await expect(lightboxPlayer(page)).toHaveAttribute('data-media', 'unplayable.mkv');
      // the app's failed video is hidden, and its error doesn't show
      await expect(page.locator('app-gallery-lightbox-media > .imgContainer > video')).toBeHidden();
      await expect(videoError(page)).toHaveCount(0);
      await expect.poll(() => playerVideo(page).evaluate((v: HTMLVideoElement) => v.currentTime), {message: 'it plays'}).toBeGreaterThan(0);

      // the play/pause button of the controls, and the Space key, drive the extension's video
      // (the controls fade out without hover: the click is dispatched to the button)
      const playPause = page.locator('app-lightbox-controls .controls-video ng-icon').first();
      await playPause.dispatchEvent('click');
      await expect.poll(() => paused(page), {message: 'paused with the button'}).toBe(true);
      await expect(page.locator('app-lightbox-controls .controls-big-play')).toBeAttached();
      await page.keyboard.press(' ');
      await expect.poll(() => paused(page), {message: 'plays again with Space'}).toBe(false);
      // and its loop setting
      await page.keyboard.press('l');
      await expect.poll(() => playerVideo(page).evaluate((v: HTMLVideoElement) => v.loop), {message: 'loop after the "l" key'}).toBe(true);
      await page.keyboard.press('l');
      await expect.poll(() => playerVideo(page).evaluate((v: HTMLVideoElement) => v.loop)).toBe(false);
      await expectNoHorizontalScroll(page, 'the lightbox with the extension\'s player');

      // the other video of the folder (next or previous) has no element: it is removed
      const hasNext = await page.locator('app-lightbox-controls #rightArrow').count() > 0;
      await page.keyboard.press(hasNext ? 'ArrowRight' : 'ArrowLeft');
      await expect(page).toHaveURL(url => url.searchParams.get('p') === 'unplayable.mp4');
      await expect(lightboxPlayer(page)).toHaveCount(0);
    });

    test('Admin should see the app\'s error for a video that no extension plays', async ({page}) => {
      await page.goto(PLAYBACK + '?p=unplayable.mp4');
      await expect(videoError(page)).toBeVisible();
      await expect(lightboxPlayer(page)).toHaveCount(0);
    });

    test('Admin should see the extension on the tile of a video without a thumbnail, and open it with a click', async ({page}) => {
      await page.goto(PLAYBACK);
      const tilePlayer = page.locator('app-gallery-grid-photo .photo-link e2e-ui-media-player');
      // once the server failed to make its thumbnail
      await expect(tilePlayer).toHaveAttribute('data-place', 'mediaTileContent');
      await expect(tilePlayer).toHaveAttribute('data-media', 'unplayable.mkv');
      await expect(tilePlayer).toHaveCount(1);
      await expect(tilePlayer).toHaveCSS('font-size', '16px');
      await expectNoHorizontalScroll(page, 'the grid with the extension\'s tile');

      await tilePlayer.click();
      await expect(page).toHaveURL(url => url.searchParams.get('p') === 'unplayable.mkv');
      await expect(lightboxPlayer(page)).toBeAttached();
    });
  });
});
