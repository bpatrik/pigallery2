// Starts different versions of the app one after the other on the same config and DB, to check upgrades and downgrades.
// Every step checks the start, the logins, the gallery, a thumbnail and saving every section of the settings page.
//
// node compat-check.mjs --out <folder> --media <photo folder> [--port 8101]
//   --app <name>=<app folder>[=<node executable>] (one per version) <name> <name> ...
// E.g. upgrade and downgrade: ... --app 3.8.0=<dir> --app new=. 3.8.0 new 3.8.0
import {spawn} from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {parseArgs} from 'node:util';

const {values: args, positionals: steps} = parseArgs({
  allowPositionals: true,
  options: {
    out: {type: 'string'}, media: {type: 'string'}, port: {type: 'string', default: '8101'}, app: {type: 'string', multiple: true, default: []}
  }
});
const apps = Object.fromEntries(args.app.map(a => a.split('=')).map(([name, dir, node]) => [name, {dir: path.resolve(dir), node: node || process.execPath}]));
if (!args.out || !args.media || !steps.length || steps.some(s => !apps[s])) {
  console.error('Usage: see the top of this file');
  process.exit(2);
}
const media = path.resolve(args.media);
const photo = fs.readdirSync(media).find(f => /^[\w-]+\.jpe?g$/i.test(f));
if (!photo) {
  throw new Error('No jpg directly in ' + media);
}
fs.mkdirSync(args.out, {recursive: true});
const data = fs.mkdtempSync(path.join(path.resolve(args.out), steps.join('_') + '-'));
for (const d of ['config/extensions', 'db', 'tmp']) {
  fs.mkdirSync(path.join(data, d), {recursive: true});
}
const configPath = path.join(data, 'config/config.json');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isNote = key => /^(__|\/\/)/.test(key); // descriptions and states of the settings

/** {'Server.port': '80', ...} without the descriptions */
const flatten = (o, prefix = '', res = {}) => {
  for (const [k, v] of Object.entries(o).filter(([key]) => !isNote(key))) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flatten(v, prefix + k + '.', res);
    } else {
      res[prefix + k] = JSON.stringify(v);
    }
  }
  return res;
};
const readConfig = () => fs.existsSync(configPath) ? flatten(JSON.parse(fs.readFileSync(configPath, 'utf8'))) : {};
const withoutNotes = o => Array.isArray(o) ? o.map(withoutNotes) : o && typeof o === 'object' ?
  Object.fromEntries(Object.entries(o).filter(([k]) => !isNote(k)).map(([k, v]) => [k, withoutNotes(v)])) : o;

class Client {
  cookies = {};

  async send(method, url, body) {
    const res = await fetch(`http://127.0.0.1:${args.port}/pgapi${url}`, {
      method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30000),
      headers: {'content-type': 'application/json', cookie: Object.entries(this.cookies).map(c => c.join('=')).join('; ')}
    });
    for (const c of res.headers.getSetCookie()) {
      const [, name, value] = c.match(/^([^=]+)=([^;]*)/);
      this.cookies[name] = value;
    }
    const text = await res.text();
    return {status: res.status, text, result: () => JSON.parse(text).result};
  }

  async login(name) {
    return (await this.send('POST', '/user/login', {loginCredential: {username: name, password: name, rememberMe: false}})).status === 200;
  }
}

let failed = false;

async function run(name, index) {
  console.log(`--- ${index + 1}. ${name}`);
  const check = (what, ok, details = '') => {
    failed ||= !ok;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + details}`);
  };
  const before = readConfig();
  const {dir, node} = apps[name];
  let log = '';
  let exited = false;
  // the same defaults as the Docker image
  const app = spawn(node, ['./src/backend/index', '--config-path=' + configPath], {
    cwd: dir, env: {
      ...process.env, NODE_ENV: 'production', 'default-Server-port': args.port, 'default-Media-folder': media,
      'default-Database-dbFolder': path.join(data, 'db'), 'default-Media-tempFolder': path.join(data, 'tmp'),
      'default-Extensions-folder': path.join(data, 'config/extensions')
    }
  });
  app.stdout.on('data', d => log += d);
  app.stderr.on('data', d => log += d);
  const exit = new Promise(resolve => app.on('close', () => resolve(exited = true)));
  try {
    const admin = new Client();
    let started = false;
    for (const end = Date.now() + 90000; !started && !exited && Date.now() < end;) {
      started = await admin.login('admin').catch(() => false);
      await sleep(250);
    }
    check('starts, the admin can log in', started && !exited, 'port in use, or see the log');
    if (!started || exited) {
      return;
    }
    if (index === 0) {
      await admin.send('PUT', '/user', {newUser: {name: 'tester', password: 'tester', role: 3}});
    }
    check('the added user can log in', await new Client().login('tester'));
    let listed = false;
    for (const end = Date.now() + 60000; !listed && Date.now() < end;) {
      listed = (await admin.send('GET', '/gallery/content/')).text.includes(photo);
      await sleep(250);
    }
    check('the gallery lists the photos', listed);
    const thumbnail = await admin.send('GET', `/gallery/content/${photo}/240`);
    check('thumbnail', thumbnail.status === 200, String(thumbnail.status));
    const settings = (await admin.send('GET', '/settings')).result();
    for (const section of Object.keys(settings).filter(k => !isNote(k) && settings[k] && typeof settings[k] === 'object')) {
      const res = await admin.send('PUT', '/settings', {settings: withoutNotes(settings[section]), settingsPath: section});
      if (res.status !== 200) {
        check('save the settings: ' + section, false, res.text.slice(0, 300));
      }
    }
    check('still runs after saving the settings', !exited);
  } catch (e) {
    check('checks', false, String(e));
  } finally {
    app.kill('SIGKILL');
    await exit;
    fs.writeFileSync(path.join(data, `${index + 1}-${name}.log`), log);
    const problems = log.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter(l => /\[(ERROR|WARN_)]|^\w*Error:/.test(l));
    problems.forEach(l => console.log('     log: ' + l.trim().slice(0, 220)));
    const after = readConfig();
    if (index > 0) {
      for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (before[k] !== after[k]) {
          console.log(`     config: ${k}: ${before[k]?.slice(0, 80) ?? '(none)'} -> ${after[k]?.slice(0, 80) ?? '(none)'}`);
        }
      }
    }
  }
}

for (const [i, step] of steps.entries()) {
  await run(step, i);
}
console.log((failed ? 'FAILED' : 'All passed') + ', logs: ' + data);
process.exitCode = failed ? 1 : 0;
