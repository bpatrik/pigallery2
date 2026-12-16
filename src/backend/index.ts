// TypeORM reads the decorator metadata of the entities, so load the polyfill before any of them
import 'reflect-metadata';
import * as os from 'node:os';
import {Server} from './server';
import {ConfigDiagnostics} from './model/diagnostics/ConfigDiagnostics';

// Photo converting and file access share the threads of Node's pool (4 by default). With more than 4 CPUs,
// converting photos could take all of them and block file access. Node reads it when the pool is first used.
process.env['UV_THREADPOOL_SIZE'] ??= String(Math.max(4, os.availableParallelism()));

if ((process.argv || []).includes('--run-diagnostics')) {
  console.log('Running diagnostics and exiting.');
  ConfigDiagnostics.runDiagnostics().then(() => {
    process.exit(0);
  }, (e) => {
    console.error(e);
    process.exit(1);
  });
} else {
  Server.getInstance();
}
