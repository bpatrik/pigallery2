// The actions of extensions on the media tiles (#1318), with the e2e extension of test/playwright/fixtures/extensions/e2e-ui:
// a form action ('Add a note', for users), one with a custom element popup ('Write a note', for users)
// and an indicator (for everyone), all only on the photo of 'extension actions'; and a client module (client/start.mts, for users)
// that marks every page with the user it started for. The popup shows an image and data from the extension's media routes.
import {APIRequestContext, expect, Page, test} from '@playwright/test';
import {ADMIN_SESSION, createDirectorySharingWithApi, deleteSharingsWithApi, expectApiOk, loginWithUi, logoutWithUi, NORMAL_USER, notLoggedIn} from './helpers';

const DIR = 'extension actions';
const PHOTO = 'action photo.jpg';

const tile = (page: Page) => page.locator('app-gallery-grid-photo').filter({has: page.locator(`img[alt="${PHOTO}"]`)});
const noteButton = (page: Page) => tile(page).getByRole('button', {name: 'Add a note'});
const indicator = (page: Page) => tile(page).getByRole('img', {name: 'E2E indicator'});
const modal = (page: Page) => page.locator('app-extension-action-modal .modal');
const popupButton = (page: Page) => tile(page).getByRole('button', {name: 'Write a note'});
const notePopup = (page: Page) => modal(page).locator('e2e-ui-note-popup');
const START_MODULE = '/client/start.mjs';
const startedFor = (page: Page) => page.locator('html[data-e2e-ui-started-for]');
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
    // all but the client module, which loads with the page
    const requested = (): string[] => allRequested.filter(u => !u.includes(START_MODULE));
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

      const res = await page.request.get('/pgapi/extensions/ui-config');
      await expectApiOk(res, 'getting the UI config');
      const configs = (await res.json()).result as { actions: { id: string }[], modules: unknown[] }[];
      expect(configs.flatMap(e => e.actions.map(a => a.id))).toEqual(['indicator']);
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
});
