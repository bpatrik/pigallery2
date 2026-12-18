/**
 * The search query is too large: the DB refused it (too many SQL parameters or a too deep expression),
 * or SearchManager did before building it.
 * This mostly happens with "some of" queries: they are expanded to every combination of their items.
 */
export class SearchQueryTooLargeException extends Error {
  private static readonly DB_LIMIT_ERRORS = [
    'too many SQL variables', // SQLite
    'Expression tree is too large', // SQLite
    'ER_PS_MANY_PARAM', // MySQL: too many placeholders
    'ER_STACK_OVERRUN', // MySQL: too deep expression
  ];

  constructor(public readonly dbError?: unknown) {
    super('The search query is too large for the database. ' +
      '"Some of" queries grow very fast with their number of items and their minimum: ' +
      'use fewer items or a lower minimum, or combine an "or" list with a person count.');
  }

  /**
   * Returns a SearchQueryTooLargeException if the DB error is about the query size, otherwise the error itself.
   */
  public static fromDBError(err: unknown): unknown {
    const e = err as { message?: string; code?: string };
    const text = (e?.message || '') + ' ' + (e?.code || '');
    if (SearchQueryTooLargeException.DB_LIMIT_ERRORS.some((m) => text.includes(m))) {
      return new SearchQueryTooLargeException(err);
    }
    return err;
  }
}
