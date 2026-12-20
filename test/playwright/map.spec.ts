// The map of the photos and GPX tracks (CUJ 10, #1254): in the gallery and in the info panel of the lightbox.
import {expect, Page, test} from '@playwright/test';
import {expectLightboxPhoto, isGalleryContent} from './helpers';

// a 1x1 transparent PNG
const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/**
 * No external network in the tests: the map tiles (OpenStreetMap by default) are blank images.
 */
const blockMapTiles = async (page: Page): Promise<void> => {
  await page.route(url => /(^|\.)tile\.openstreetmap\.org$/.test(url.hostname) || url.hostname === 'api.mapbox.com',
    route => route.fulfill({status: 200, contentType: 'image/png', body: BLANK_PNG}));
};

test.describe('Map', () => {

  test.beforeEach(async ({page}) => {
    await blockMapTiles(page);
  });

  test('Gallery map should show the photos with GPS and open the map with the GPX tracks', async ({page}) => {
    const content = page.waitForResponse(res => isGalleryContent(new URL(res.url())));
    await page.goto('/gallery/');
    await content;

    // the small map next to the blog: a marker for each photo with GPS
    const map = page.locator('app-gallery-map');
    await map.scrollIntoViewIfNeeded();
    await expect(map.locator('#map .leaflet-map')).toBeVisible();
    await expect.poll(() => map.locator('#map .leaflet-marker-pane .leaflet-marker-icon').count(), {message: 'markers on the small map'})
      .toBeGreaterThan(1);

    // a click opens the big map: the photos (clustered) and the GPX tracks of the folder
    const gpx = page.waitForResponse(res => /\.gpx\/bestFit$/.test(decodeURIComponent(new URL(res.url()).pathname)));
    await map.locator('button.overlay').click();
    await expect(page).toHaveURL(url => url.searchParams.get('map') === 'true');
    const bigMap = page.locator('app-gallery-map-lightbox');
    await expect(bigMap.locator('.leaflet-container')).toBeVisible();
    await expect.poll(() => bigMap.locator('.leaflet-marker-pane .leaflet-marker-icon').count(), {message: 'markers on the big map'})
      .toBeGreaterThan(0);
    // a GPX file, not a JSON answer: the HTTP status is the check
    expect((await gpx).ok(), 'a GPX file of the folder loads').toBe(true);
    await expect.poll(() => bigMap.locator('path.gpx-line').count(), {message: 'GPX tracks on the big map'}).toBeGreaterThan(0);
    await expect(bigMap.locator('path.gpx-end').first(), 'a dot where a track ends').toBeAttached();

    // nearby photos are one marker: one of the photos with their number
    const cluster = bigMap.locator('.leaflet-marker-pane .photo-cluster').first();
    await expect(cluster.locator('img')).toBeVisible();
    await expect(cluster.locator('.map-cluster-count')).toHaveText(/^\d+$/);

    // Escape closes it
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(url => !url.searchParams.has('map'));
  });

  // #1260
  test('Map should show the videos with GPS', async ({page}) => {
    // the only result is the video
    await page.goto('/search/bunny');
    const map = page.locator('app-gallery-map');
    await map.scrollIntoViewIfNeeded();
    await expect(map.locator('#map .leaflet-marker-pane .leaflet-marker-icon')).toHaveCount(1);

    await map.locator('button.overlay').click();
    const bigMap = page.locator('app-gallery-map-lightbox');
    // its thumbnail is the marker (the GPX tracks have pins), and it opens the video
    await bigMap.locator('.leaflet-marker-pane img.photo-icon').click();
    await bigMap.locator('.leaflet-popup img.clickable').click();
    await expect(page).toHaveURL(url => !!url.searchParams.get('p')?.endsWith('bunny.mp4') && !url.searchParams.has('map'));
    await expect(page.locator('app-gallery-lightbox-media video').last()).toBeAttached();
  });

  // #470: closing a photo opened from the map goes back to the map; back then closes the map, it does not open the photo again
  // The grid under the map does not scroll to the photo, so closing the map does not scroll back either
  test('Closing a photo opened from the map should go back to the map', async ({page}) => {
    const content = page.waitForResponse(res => isGalleryContent(new URL(res.url())));
    await page.goto('/gallery/');
    await content;
    const map = page.locator('app-gallery-map');
    await map.scrollIntoViewIfNeeded();
    const scrollY = (): Promise<number> => page.evaluate(() => window.scrollY);
    const startY = await scrollY();
    await map.locator('button.overlay').click();
    await expect(page).toHaveURL(url => url.searchParams.get('map') === 'true');
    const bigMap = page.locator('app-gallery-map-lightbox');
    await expect.poll(() => bigMap.locator('.leaflet-marker-pane .leaflet-marker-icon').count(), {message: 'markers on the big map'})
      .toBeGreaterThan(0);

    // a cluster zooms in on a click; a photo marker opens its popup
    const photoMarker = bigMap.locator('.leaflet-marker-pane .leaflet-marker-icon.photo-icon').first(); // not a GPX track marker
    for (let i = 0; i < 10 && !(await photoMarker.isVisible()); i++) {
      await bigMap.locator('.leaflet-marker-pane .marker-cluster').first().click();
      await page.waitForTimeout(500); // the zoom animation of the cluster
    }
    await photoMarker.click();
    const preview = bigMap.locator('.leaflet-popup img.clickable');
    await preview.click();
    await expect(page).toHaveURL(url => url.searchParams.has('p') && !url.searchParams.has('map'));
    // the controls show up once the opening animation ended (the last photo has no right arrow)
    await expect(page.locator('app-lightbox-controls ng-icon[name="ionCloseOutline"]')).toBeVisible();
    // the map listens to Escape until its closing animation ended
    await expect(bigMap.locator('.leaflet-container')).toBeHidden();
    expect(await scrollY(), 'the grid did not scroll to the photo').toBe(startY);

    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(url => url.searchParams.get('map') === 'true' && !url.searchParams.has('p'));
    await expect(bigMap.locator('.leaflet-container')).toBeVisible();
    expect(await scrollY(), 'closing the photo did not scroll the grid').toBe(startY);

    await page.goBack();
    await expect(page).toHaveURL(url => !url.searchParams.has('map') && !url.searchParams.has('p'));
    await expect(page.locator('app-gallery-lightbox-media img')).toHaveCount(0);
    // the map closes into the small map, which is still on the screen: the page stays where it was
    await expect(bigMap.locator('.leaflet-container')).toBeHidden();
    await expect.poll(scrollY, {message: 'the page did not scroll'}).toBe(startY);
  });

  // GHSA-mm2c-wvwj-2g5g: the GPX file is not trusted, its texts are shown as text, its html does not run
  test('GPX popup should show the html of the file as text', async ({page}) => {
    await page.goto('/gallery/' + encodeURIComponent('extension actions/drawing') + '?map=true');
    const bigMap = page.locator('app-gallery-map-lightbox');
    await bigMap.locator('path.gpx-line').first().click();

    const popup = bigMap.locator('.leaflet-popup-content');
    await expect(popup).toContainText('track with html.gpx: <img src="invalid://probe" onerror="window.gpxScriptRan=true">Track with html');
    await expect(popup).toContainText('<b>Author</b>');
    await expect(popup).toContainText('<i>Description</i>');
    await expect(popup.getByTitle('Duration'), 'the track took 30 minutes').toHaveText(/30m/);
    await expect(popup.locator('img, b, i')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { gpxScriptRan?: boolean }).gpxScriptRan)).toBeUndefined();
  });

  test('Info panel should show the place of a photo on the map', async ({page}) => {
    // IMG_5910.jpg was taken in Berkeley
    await page.goto('/gallery/?p=IMG_5910.jpg');
    await expectLightboxPhoto(page, 'IMG_5910.jpg');
    await expect(page.locator('app-lightbox-controls #rightArrow')).toBeVisible();
    await page.keyboard.press('i');

    const panel = page.locator('app-info-panel');
    await expect(panel.locator('#map.leaflet-container')).toBeVisible();
    await expect(panel.locator('#map .leaflet-marker-icon')).toHaveCount(1);
    await expect(panel.locator('#map .leaflet-marker-icon')).toBeInViewport();
    // the GPS coordinates next to it
    await expect(panel.getByTitle('Click GPS coordinates to search for nearby media')).toContainText(/\d+\.\d+,\s*-?\d+\.\d+/);
  });

  test('Info panel should show a pin, also when the small map was never on the screen', async ({page}) => {
    // on a short screen the gallery scrolls past the small map to the photo, so the map of the folder never loads
    await page.setViewportSize({width: 1280, height: 400});
    await page.goto('/gallery/?p=IMG_5910.jpg');
    await expectLightboxPhoto(page, 'IMG_5910.jpg');
    expect(await page.locator('app-gallery-map').count(), 'the small map is not loaded').toBe(0);
    await expect(page.locator('app-lightbox-controls #rightArrow')).toBeVisible();
    await page.keyboard.press('i');

    const pin = page.locator('app-info-panel #map .marker-svg-pin');
    await expect(pin).toBeVisible();
    // a pin, not a plain dot
    await expect(pin).toHaveCSS('position', 'absolute');
    await expect(pin).toHaveCSS('border-top-left-radius', '50%');
  });

  test('Info panel map should follow the photo when switching photos', async ({page}) => {
    await page.goto('/gallery/4MinsAroundTheWorld?p=UTC-20240413-203430-Auckland.jpg');
    await expectLightboxPhoto(page, 'UTC-20240413-203430-Auckland.jpg');
    await expect(page.locator('app-lightbox-controls #rightArrow')).toBeVisible();
    await page.keyboard.press('i');

    const map = page.locator('app-info-panel #map');
    const pin = map.locator('.leaflet-marker-icon');
    // how far the pin is from the middle of the map, in pixels
    const pinOffset = async (): Promise<number> => {
      const m = await map.boundingBox();
      const p = await pin.boundingBox();
      if (!m || !p) {
        return Infinity;
      }
      return Math.hypot(p.x + p.width / 2 - (m.x + m.width / 2), p.y + p.height / 2 - (m.y + m.height / 2));
    };
    await expect(pin).toBeVisible();
    await expect.poll(pinOffset, {message: 'the pin of the first photo is in the middle'}).toBeLessThan(30);

    await page.keyboard.press('ArrowRight');
    await expectLightboxPhoto(page, 'UTC-20240413-203830-NewYork.jpg');
    await expect.poll(pinOffset, {message: 'the pin of the next photo is in the middle'}).toBeLessThan(30);
  });
});
