import * as http from 'node:http';
import {AddressInfo} from 'node:net';
import express, {NextFunction, Request, Response} from 'express';
import {expect} from 'chai';
import {Config} from '../../../../src/common/config/private/Config';
import {ContentWrapperUtils} from '../../../../src/common/entities/ContentWrapper';
import {SearchResultDTO} from '../../../../src/common/entities/SearchResultDTO';
import {GalleryMWs} from '../../../../src/backend/middlewares/GalleryMWs';
import {RenderingMWs} from '../../../../src/backend/middlewares/RenderingMWs';
import {ServerTimingMWs} from '../../../../src/backend/middlewares/ServerTimingMWs';
import {LoggerRouter} from '../../../../src/backend/routes/LoggerRouter';
import {TestHelper} from '../../../TestHelper';

describe('ServerTimingMWs', () => {
  let server: http.Server;

  before(TestHelper.resetConfig);

  afterEach((done) => {
    TestHelper.resetConfig();
    server.close(done);
    server.closeAllConnections();
  });

  /** Lists two photos with an accent in their names, like the routes of the gallery do */
  const listPhotos = async (): Promise<{ timing: string | null, type: string | null, body: string }> => {
    const app = express();
    LoggerRouter.route(app);
    app.get('/list',
      (req: Request, res: Response, next: NextFunction) => {
        const media = ['á.jpg', 'é.jpg'].map(name => ({
          name, directory: {path: './', name: '.'}, metadata: {size: {width: 1, height: 1}, creationDate: 0, fileSize: 1}
        }));
        req.resultPipe = ContentWrapperUtils.build(null, {media, directories: [], metaFile: []} as unknown as SearchResultDTO);
        next();
      },
      GalleryMWs.cleanUpGalleryResults,
      ServerTimingMWs.addServerTiming,
      RenderingMWs.renderResult
    );
    await new Promise<void>(resolve => {
      server = app.listen(0, () => resolve());
    });
    const res = await fetch(`http://localhost:${(server.address() as AddressInfo).port}/list`);
    return {timing: res.headers.get('server-timing'), type: res.headers.get('content-type'), body: await res.text()};
  };

  it('should add the number of media, the size of the JSON and the total time', async () => {
    Config.Server.Log.logServerTiming = true;
    const {timing, type, body} = await listPhotos();
    expect(timing).to.match(/(^|, )4\.json;dur=[\d.e-]+;desc="create JSON \(\d+ kB\)"/);
    expect(timing).to.match(/(^|, )5\.media;desc="2 media"/);
    expect(timing).to.match(/(^|, )total;dur=\d+;desc="Server"/);
    expect(type).to.equal('application/json; charset=utf-8');
    expect(JSON.parse(body).result.searchResult.media.map((m: { n: string }) => m.n)).to.deep.equal(['á.jpg', 'é.jpg']);
  });

  it('should not add timing if it is off', async () => {
    Config.Server.Log.logServerTiming = false;
    const {timing, type, body} = await listPhotos();
    expect(timing).to.equal(null);
    expect(type).to.equal('application/json; charset=utf-8');
    expect(JSON.parse(body).error).to.equal(null);
  });
});
