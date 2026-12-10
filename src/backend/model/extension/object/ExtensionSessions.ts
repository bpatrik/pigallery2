import {SessionContext} from '../../SessionContext';
import {ExtensionSession} from '../IExtension';

/**
 * Turns the request's SessionContext into the opaque session that extensions get, and back.
 * The context stays in a WeakMap, so extensions can't read or change the projection, and a session object
 * the app did not create is refused.
 */
export class ExtensionSessions {
  private static readonly contexts = new WeakMap<ExtensionSession, SessionContext>();

  public static wrap(context: SessionContext): ExtensionSession {
    const session: ExtensionSession = Object.freeze({
      user: Object.freeze({id: context.user.id, name: context.user.name, role: context.user.role}),
      projectionKey: context.user.projectionKey
    });
    ExtensionSessions.contexts.set(session, context);
    return session;
  }

  public static unwrap(session: ExtensionSession): SessionContext {
    const context = ExtensionSessions.contexts.get(session);
    if (!context) {
      throw new Error('Unknown session: pass the session object that the app gave to the callback');
    }
    return context;
  }
}
