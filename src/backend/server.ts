import {Config} from '../common/config/private/Config';
import express from 'express';
import cookieParser from 'cookie-parser';
import session from 'cookie-session';
import * as _http from 'node:http';
import {Server as HttpServer} from 'node:http';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import locale from 'locale';
import {ObjectManagers} from './model/ObjectManagers';
import {Logger} from './Logger';
import {LoggerRouter} from './routes/LoggerRouter';
import {ConfigDiagnostics} from './model/diagnostics/ConfigDiagnostics';
import {Localizations} from './model/Localizations';
import {CookieNames} from '../common/CookieNames';
import {Router} from './routes/Router';
import {PhotoProcessing} from './model/fileaccess/fileprocessing/PhotoProcessing';
import {Event} from '../common/event/Event';
import {ConfigClassBuilder} from 'typeconfig/node';
import {ConfigClassOptions} from 'typeconfig/common';
import {ServerConfig} from '../common/config/private/PrivateConfig';

declare const process: NodeJS.Process;

const LOG_TAG = '[server]';

export class Server {
  public onStarted = new Event<void>();
  // set by init(), which the constructor calls
  public app!: express.Express;
  private server!: HttpServer;

  public static instance: Server | null = null;

  public static getInstance(): Server {
    if (!this.instance) {
      this.instance = new Server();
    }
    return this.instance;
  }

  constructor(listen = true) {
    if (!(process.env['NODE_ENV'] === 'production')) {
      Logger.info(
        LOG_TAG,
        'Running in DEBUG mode, set env variable NODE_ENV=production to disable '
      );
    }
    this.init(listen).catch(console.error);
  }

  get Server(): HttpServer {
    return this.server;
  }

  async init(listen = true): Promise<void> {
    this.app = express();
    LoggerRouter.route(this.app);
    this.app.set('view engine', 'ejs');

    Logger.info(LOG_TAG, 'running diagnostics...');
    await ConfigDiagnostics.runDiagnostics();
    Logger.verbose(
      LOG_TAG,
      () => 'using config from ' +
        (
          ConfigClassBuilder.attachPrivateInterface(Config)
            .__options as ConfigClassOptions<ServerConfig>
        ).configPath +
        ':'
    );
    Logger.verbose(LOG_TAG, () => JSON.stringify(Config.toJSON({attachDescription: false}), (k, v: unknown) => {
      const MAX_LENGTH = 80;
      if (typeof v === 'string' && v.length > MAX_LENGTH) {
        v = v.slice(0, MAX_LENGTH - 3) + '...';
      }
      return v;
    }, 2));


    /**
     * Session above all
     */

    this.app.use(
      session({
        name: CookieNames.session,
        keys: Config.Server.sessionSecret,
        // CSRF protection: other sites can't send the session with their POST requests
        sameSite: 'lax',
      })
    );

    /**
     * Parse parameters in POST
     */
    // for parsing application/json
    this.app.use(express.json());
    this.app.use(cookieParser());

    PhotoProcessing.init();
    Localizations.init();

    this.app.use(locale(Config.Server.languages, 'en'));
    await ObjectManagers.getInstance().init();

    Router.route(this.app);

    // Get PORT from environment and store in Express.
    this.app.set('port', Config.Server.port);

    // Set express 'trust proxy' setting to extract Remote Client IP
    // from optional reverse proxies trusted headers
    // See https://expressjs.com/en/guide/behind-proxies.html
    this.app.set('trust proxy', Server.getAppTrustProxyConfig());
    if (Config.Server.trustProxy === 'true') {
      Logger.warn(LOG_TAG, 'Server.trustProxy is "true": every client can fake its IP with an X-Forwarded-For header, also in the failed login logs that fail2ban reads. ' +
        'Behind a reverse proxy on a private network use "uniquelocal" instead.');
    }

    // Create HTTP server.
    this.server = _http.createServer(this.app);
    // longer than the clients that reuse idle connections (reverse proxies keep theirs for 60 s by default, e.g. nginx):
    // closing one while a client reuses it fails its request (ECONNRESET, or a 502 of the proxy)
    this.server.keepAliveTimeout = 65 * 1000;

    // Listen on provided PORT, on all network interfaces.
    if (listen) {
      this.server.listen(Config.Server.port, Config.Server.host);
    }
    this.server.on('error', this.onError);
    this.server.on('listening', this.onListening);
    this.server.on('close', this.onClose);

    // Sigterm handler
    process.removeAllListeners('SIGTERM');
    process.on('SIGTERM', this.SIGTERM);

    if (!listen) {
      this.onStarted.trigger();
    }
  }

  private SIGTERM = () => {
    Logger.info(LOG_TAG, 'SIGTERM signal received');
    this.server.close(() => {
      process.exit(0);
    });
  };

  /**
   *
   * Event listener for HTTP server "error" event.
   */
  private onError = (error: NodeJS.ErrnoException) => {
    if (error.syscall !== 'listen') {
      Logger.error(LOG_TAG, 'Server error', error);
      throw error;
    }

    const bind = Config.Server.host + ':' + Config.Server.port;

    // handle specific listen error with friendly messages
    switch (error.code) {
      case 'EACCES':
        Logger.error(LOG_TAG, bind + ' requires elevated privileges');
        process.exit(1);
        break;
      case 'EADDRINUSE':
        Logger.error(LOG_TAG, bind + ' is already in use');
        process.exit(1);
        break;
      default:
        throw error;
    }
  };

  /**
   * Event listener for HTTP server "listening" event.
   */
  private onListening = () => {
    const addr = this.server.address();
    const bind =
      typeof addr === 'string' ? 'pipe ' + addr : 'port ' + addr?.port;
    Logger.info(LOG_TAG, 'Listening on ' + bind);
    this.onStarted.trigger();
  };

  /**
   * Event listener for HTTP server "close" event.
   */
  private onClose = () => {
    Logger.info(LOG_TAG, 'Closed http server');
  };

  private static getAppTrustProxyConfig(): boolean | string | number {
    const trustProxyValue = Config.Server.trustProxy;

    switch (trustProxyValue) {
      case "true":
        return true;
        break;

      case "false":
        return false;
        break;

      default:
        if (/^\d+$/.test(trustProxyValue)) {
          return Number(trustProxyValue);
        }

        return trustProxyValue;
    }
  }

  public Stop(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.server.listening) {
        return resolve();
      }
      this.server.close((err) => {
        if (!err) {
          return resolve();
        }
        reject(err);
      });
    });
  }
}






