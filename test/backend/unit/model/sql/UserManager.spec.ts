import * as chai from 'chai';
import {mock} from 'node:test';
import * as bcrypt from 'bcrypt';
import {PasswordHelper} from '../../../../../src/backend/model/PasswordHelper';
import {expect} from 'chai';
import {UserDTO, UserRoles} from '../../../../../src/common/entities/UserDTO';
import {DirectorySearch, ORSearchQuery, SearchQueryTypes, TextSearch} from '../../../../../src/common/entities/SearchQueryDTO';
import {DBTestHelper} from '../../../DBTestHelper';
import {ObjectManagers} from '../../../../../src/backend/model/ObjectManagers';
import {Utils} from '../../../../../src/common/Utils';
import {UserManager} from '../../../../../src/backend/model/database/UserManager';
import chaiAsPromised from 'chai-as-promised';
import {SQLConnection} from '../../../../../src/backend/model/database/SQLConnection';
import {UserEntity} from '../../../../../src/backend/model/database/enitites/UserEntity';
import {VersionEntity} from '../../../../../src/backend/model/database/enitites/VersionEntity';
import {TestHelper} from '../../../../TestHelper';

chai.use(chaiAsPromised);

declare let describe: any;
declare const it: any;
declare const beforeEach: any;
declare const after: any;
const tmpDescribe = describe;
describe = DBTestHelper.describe(); // fake it so the IDE plays nicely (recognize the test)

describe('UserManager', (sqlHelper: DBTestHelper) => {
  before(TestHelper.resetConfig);
  describe = tmpDescribe;
  describe('buildContext',async () => {

    const testUser: UserDTO = {
      id: 1,
      name: 'test',
      password: 'testp',
      role: UserRoles.User
    };
    // Reset ObjectManagers before each test
    beforeEach(async () => {
      await sqlHelper.initDB();
      const um = ObjectManagers.getInstance().UserManager;
      // only the test user, without the default admin
      for (const user of await um.find({})) {
        await um.deleteUser(user.id);
      }
      await um.createUser(Utils.clone(testUser));
    });

    after(sqlHelper.clearDB);

    describe('findOne',async () => {
      it('should return when passwords and name is also set', async () => {
        // Create a basic user with no queries
        const um = new UserManager();

        const u = await um.findOne({name: 'test',password: 'testp'});
        expect(u).to.not.be.null;
        expect(u!.name).to.eql('test');
      });
      it('should return when passwords is not set', async () => {
        // Create a basic user with no queries
        const um = new UserManager();

        const u = await um.findOne({name: 'test'});
        expect(u).to.not.be.null;
        expect(u!.name).to.eql('test');
      });

      it('should return null when passwords is  empty string', async () => {
        // Create a basic user with no queries
        const um = new UserManager();

        await expect(um.findOne({name: 'test', password: ''})).to.be.rejectedWith(Error);
      });

      it('should check a password for an unknown user too, so the response time does not tell which users exist', async () => {
        const um = new UserManager();
        const compare = mock.method(PasswordHelper, 'comparePassword');
        try {
          for (const name of ['test', 'unknown', 'Árvíztűrő']) {
            compare.mock.resetCalls();
            await expect(um.findOne({name, password: 'bad'})).to.be.rejectedWith('No entry found');
            expect(compare.mock.callCount(), name).to.equal(1);
            // the cost of the check depends on the rounds of the hash
            expect(bcrypt.getRounds(compare.mock.calls[0].arguments[1]!), name)
              .to.equal(bcrypt.getRounds(PasswordHelper.cryptPassword('any')));
          }
        } finally {
          compare.mock.restore();
        }
      });

      it('should reject an unknown user even if the password check passes', async () => {
        const compare = mock.method(PasswordHelper, 'comparePassword', () => true);
        try {
          await expect(new UserManager().findOne({name: 'unknown', password: 'any'})).to.be.rejectedWith('No entry found');
        } finally {
          compare.mock.restore();
        }
      });

    });

    // a lookup with a missing value must not match the first row (e.g.: the admin)
    describe('missing lookup values', async () => {
      beforeEach(async () => {
        await ObjectManagers.getInstance().UserManager.createUser({
          name: 'Árvíztűrő',
          password: 'pass',
          role: UserRoles.Admin
        } as UserDTO);
      });

      it('should reject findOne without a value', async () => {
        const um = new UserManager();
        await expect(um.findOne({name: undefined})).to.be.rejectedWith(Error);
        await expect(um.findOne({id: undefined})).to.be.rejectedWith(Error);
        await expect(um.findOne({oidcSubject: undefined})).to.be.rejectedWith(Error);
        await expect(um.findOne({name: undefined, password: 'testp'})).to.be.rejectedWith(Error);
        await expect(um.findOne({})).to.be.rejectedWith(Error);
      });

      it('should reject find with an undefined value', async () => {
        const um = new UserManager();
        await expect(um.find({name: undefined})).to.be.rejectedWith(Error);
        expect((await um.find({})).length).to.eql(2);
      });

      it('should reject changing a user without an id', async () => {
        const um = new UserManager();
        await expect(um.deleteUser(undefined!)).to.be.rejectedWith(Error);
        await expect(um.deleteUser(NaN)).to.be.rejectedWith(Error);
        await expect(um.changeRole(undefined!, UserRoles.Guest)).to.be.rejectedWith(Error);
        await expect(um.setOidcSubject(undefined!, 'https://idp|123')).to.be.rejectedWith(Error);
        await expect(um.updateSettings(undefined!, {newPassword: 'x'})).to.be.rejectedWith(Error);

        const users = (await um.find({})).sort((a, b) => a.id - b.id);
        expect(users.map(u => ({name: u.name, role: u.role, oidcSubject: u.oidcSubject}))).to.deep.equal([
          {name: 'test', role: UserRoles.User, oidcSubject: null},
          {name: 'Árvíztűrő', role: UserRoles.Admin, oidcSubject: null}
        ]);
        expect(await um.findOne({name: 'test', password: 'testp'})).to.not.be.null;
      });
    });

    describe('createUser', async () => {
      const readUser = async (name: string) => Utils.clone(await new UserManager().findOne({name}));

      it('should add a new user instead of changing the one with the same id', async () => {
        const um = new UserManager();
        const before = (await readUser('test'))!;

        const created = await um.createUser({id: before.id, name: 'new user', password: 'new pass', role: UserRoles.Admin});

        expect(created.id).to.be.a('number').and.not.equal(before.id);
        expect((await readUser('new user'))!.id).to.equal(created.id);
        expect(await readUser('test')).to.deep.equal(before);
        expect((await um.find({})).length).to.equal(2);
      });

      it('should reject an already used name and keep the existing user', async () => {
        const um = new UserManager();
        const before = (await readUser('test'))!;

        await expect(um.createUser({name: 'test', password: 'new pass', role: UserRoles.Admin} as UserDTO)).to.be.rejectedWith(Error);
        await expect(um.createUser({id: before.id, name: 'test', password: 'new pass', role: UserRoles.Admin})).to.be.rejectedWith(Error);

        expect(await readUser('test')).to.deep.equal(before);
        expect((await um.find({})).length).to.equal(1);
      });

      it('should save all fields and return the created user', async () => {
        const um = new UserManager();
        const fields = {
          name: 'Árvíztűrő',
          role: UserRoles.User,
          oidcSubject: 'https://idp|123',
          overrideAllowBlockList: true,
          allowQuery: {type: SearchQueryTypes.any_text, value: 'cat'} as TextSearch,
          blockDirectoryList: [{type: SearchQueryTypes.directory, value: 'private'} as DirectorySearch]
        };

        const created = await um.createUser({...Utils.clone(fields), password: 'pass'} as Partial<UserDTO> as UserDTO);

        expect(created).to.deep.include(fields);
        expect(created.id).to.be.a('number');
        const stored = await um.findOne({name: fields.name, password: 'pass'});
        expect(stored).to.deep.include({...fields, id: created.id, allowDirectoryList: null, blockQuery: null});
      });

      it('should refuse an allow or block query with an empty group', async () => {
        const um = new UserManager();
        const before = (await readUser('test'))!;
        // 'cat or ()' in the search field
        const query = {
          type: SearchQueryTypes.OR,
          list: [{type: SearchQueryTypes.any_text, value: 'cat'} as TextSearch, {type: SearchQueryTypes.any_text, value: ''} as TextSearch]
        } as ORSearchQuery;

        for (const key of ['allowQuery', 'blockQuery']) {
          await expect(um.createUser({name: 'new user', password: 'pass', role: UserRoles.User, [key]: query} as Partial<UserDTO> as UserDTO))
            .to.be.rejectedWith('empty group');
          await expect(um.updateSettings(before.id, {overrideAllowBlockList: true, [key]: query})).to.be.rejectedWith('empty group');
        }
        expect(await readUser('test')).to.deep.equal(before);
        expect((await um.find({})).length).to.equal(1);
      });
    });

    describe('oidc', async () => {
      it('should set and unset the OIDC subject', async () => {
        const um = new UserManager();
        const u = await um.findOne({name: 'test'});

        await um.setOidcSubject(u!.id, 'https://idp|123');
        expect((await um.findOne({oidcSubject: 'https://idp|123'}))!.id).to.eql(u!.id);

        await um.setOidcSubject(u!.id, null);
        expect(await um.findOne({oidcSubject: 'https://idp|123'})).to.be.null;
      });

      it('should keep users on scheme update if the old scheme misses a column', async () => {
        const connection = await SQLConnection.getConnection();
        const tableName = connection.getMetadata(UserEntity).tableName;
        await connection.query(`ALTER TABLE ${tableName} DROP COLUMN oidcSubject`);
        await connection.query(`UPDATE ${connection.getMetadata(VersionEntity).tableName} SET version = 0`);

        await (SQLConnection as any).schemeSync(connection);

        const u = await new UserManager().findOne({name: 'test', password: 'testp'});
        expect(u!.role).to.eql(UserRoles.User);
        expect(u!.oidcSubject).to.be.null;
      });
    });
  });
});

