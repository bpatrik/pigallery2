import {DatabaseType} from '../../../../../src/common/config/Enums';
import * as fs from 'node:fs';
import {Config} from '../../../../../src/common/config/private/Config';
import {Server} from '../../../../../src/backend/server';
import {ServerConfig} from '../../../../../src/common/config/private/PrivateConfig';
import {ProjectPath} from '../../../../../src/backend/ProjectPath';
import {TAGS} from '../../../../../src/common/config/public/ClientConfig';
import {ObjectManagers} from '../../../../../src/backend/model/ObjectManagers';
import {UserRoles} from '../../../../../src/common/entities/UserDTO';
import {ExtensionConfigWrapper} from '../../../../../src/backend/model/extension/config/ExtensionConfigWrapper';
import {TestHelper} from '../../../../TestHelper';
import * as chai from 'chai';
import {default as chaiHttp, request} from 'chai-http';

process.env['NODE_ENV'] = 'test';
const should = chai.should();
chai.use(chaiHttp);

describe('SettingsRouter', () => {

  let server: Server;
  beforeEach(async () => {
    await fs.promises.rm(TestHelper.TMP_DIR, {recursive: true, force: true});
    Config.Database.type = DatabaseType.sqlite;
    Config.Database.dbFolder = TestHelper.TMP_DIR;
    Config.Extensions.folder = 'notexisting';
    ProjectPath.reset();

    server = new Server(false);
    await server.onStarted.wait();
    //   await ObjectManagers.getInstance().init();
  });


  afterEach(async () => {
    await ObjectManagers.reset();
    await fs.promises.rm(TestHelper.TMP_DIR, {recursive: true, force: true});
  });

  describe('/GET settings', () => {
    it('it should GET the settings', async () => {
      Config.Users.authenticationRequired = false;
      Config.Users.unAuthenticatedUserRole = UserRoles.Admin;
      const originalSettings = await ExtensionConfigWrapper.original();

      originalSettings.Environment.upTime = null!;
      const originalJSON = JSON.parse(JSON.stringify(originalSettings.toJSON({
        attachState: true,
        attachVolatile: true,
        skipTags: {secret: true} as TAGS
      })));

      const result = await request.execute(server.Server)
        .get(Config.Server.apiPath + '/settings');

      result.should.have.status(200);
      result.body.should.be.a('object');
      should.equal(result.body.error, null);
      (result.body.result as ServerConfig).Environment.upTime = null!;
      result.body.result.should.deep.equal(originalJSON);
    });
  });
});
