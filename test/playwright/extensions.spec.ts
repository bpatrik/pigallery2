// The actions of extensions on the media tiles (#1318), with the e2e extension of test/playwright/fixtures/extensions/e2e-ui:
// a form action ('Add a note', for users) and an indicator (for everyone), both only on the photo of 'extension actions'.
import {APIRequestContext, expect, Page, test} from '@playwright/test';
import {ADMIN_SESSION, createDirectorySharingWithApi, deleteSharingsWithApi, expectApiOk, loginWithUi, notLoggedIn} from './helpers';

const DIR = 'extension actions';
const PHOTO = 'action photo.jpg';

const tile = (page: Page) => page.locator('app-gallery-grid-photo').filter({has: page.locator(`img[alt="${PHOTO}"]`)});
const noteButton = (page: Page) => tile(page).getByRole('button', {name: 'Add a note'});
const indicator = (page: Page) => tile(page).getByRole('img', {name: 'E2E indicator'});
const modal = (page: Page) => page.locator('app-extension-action-modal .modal');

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

  test('Other photos should not get the buttons', async ({page}) => {
    await page.goto('/gallery/');
    await expect(page.locator('app-gallery-grid-photo').first()).toBeVisible();
    await page.locator('app-gallery-grid-photo').first().hover();
    await expect(page.locator('app-gallery-grid-photo .media-button')).toHaveCount(0);
  });

  test.describe('after logging in', () => {
    test.use(notLoggedIn);

    // the login page got no actions; the app loads them after the login, without reloading the page
    test('User should get the actions of their role', async ({page}) => {
      await loginWithUi(page);
      const folder = page.locator('app-gallery-directory').filter({hasText: DIR});
      await folder.click();
      await expect(tile(page)).toBeVisible();
      await tile(page).hover();
      await expect(noteButton(page)).toBeVisible();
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
      await page.goto('/share/' + sharingKey);
      await expect(tile(page)).toBeVisible();
      await expect(indicator(page)).toBeVisible();
      await tile(page).hover();
      await expect(noteButton(page)).toHaveCount(0);

      const res = await page.request.get('/pgapi/extension/ui-config');
      await expectApiOk(res, 'getting the UI config');
      expect(((await res.json()).result as { actions: { id: string }[] }[]).flatMap(e => e.actions.map(a => a.id))).toEqual(['indicator']);
      // the server refuses the action too
      const run = await page.request.post('/pgapi/extension/e2e-ui/ui/action/note', {data: {items: [DIR + '/' + PHOTO], data: {}}});
      expect(run.status()).toBe(403);
    });
  });
});
