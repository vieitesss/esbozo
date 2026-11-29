/**
 * The page's own storage, for the place the Style note and the Rail rest at.
 *
 * A move is the page's chrome, not the Scene's, so it is kept in the browser
 * beside the Scene rather than in it.
 */

/**
 * The page's own storage, or null when the browser will not even hand it over: a
 * blocked origin throws as the property is read, before any call on it.
 */
export function pageStorage(): Storage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}
