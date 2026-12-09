/**
 * What the page on screen is about: a show (show pages) or a film (show and film pages). The tools read it when
 * they are called, to default to it, so their definitions are the same on every page (Chrome's best practices:
 * static registration; and a stable tool list keeps an agent's prompt cache).
 */
export interface OnScreen {
  /** Show id, e.g. "S-1062". */
  show?: string;
  /** Film title and day + time of that show, e.g. "Space drama", "Fri 11 Dec 20:00". */
  film?: string;
  when?: string;
  /** Film id, e.g. "space-drama". */
  filmId?: string;
}

let current: OnScreen = {};

export const onScreen = {
  get: (): OnScreen => current,
  /** Set while a page is mounted; the returned function clears it again (unless a newer page set its own). */
  set(next: OnScreen): () => void {
    current = next;
    return () => {
      if (current === next) current = {};
    };
  },
};
