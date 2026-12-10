import {IExtensionDB} from '../IExtension';
import {SQLConnection} from '../../database/SQLConnection';
import {DataSource} from 'typeorm';
import {ILogger} from '../../../Logger';
import {ExtensionResourceTracker} from './ExtensionResourceTracker';

export class ExtensionDB implements IExtensionDB {

  constructor(private readonly extLogger: ILogger,
              private readonly resources: ExtensionResourceTracker) {
  }

  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  _getAllTables(): Function[] {
    return SQLConnection.getEntries();
  }

  getSQLConnection(): Promise<DataSource> {
    return SQLConnection.getConnection();
  }

  /**
   * The tables stay in the DB after a clean up; their entity classes are removed, so a reload adds the new ones.
   */
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  async setExtensionTables(tables: Function[]): Promise<void> {
    await this.resources.track('extension tables', async () => {
      this.extLogger.debug('Adding ' + tables?.length + ' extension tables to DB');
      await SQLConnection.addEntries(tables);
    }, () => SQLConnection.removeEntries(tables));
  }

}
