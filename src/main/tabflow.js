'use strict';

// Which tab comes next, as people know it from Chrome: a tab a link opened
// stands right behind the tab it came from, several of them in the order
// they were opened, and closing one leads to the next of them, in the end
// back to the page they came from. Plus the tabs closed last, for
// Ctrl+Shift+T.
//
// Everything here is kept in memory only, never written to the disk.
// Electron-free, see test/tabflow.test.js.

const MAX_CLOSED = 15;

class TabFlow {
  constructor() {
    this.openers = new Map(); // tab -> { from: the tab it was opened from, passing }
    this.closed = []; // newest last
  }

  // ----------------------------------------------------------- openers ---

  /**
   * passing: an empty tab the user opened themselves. Closed at once it
   * leads back to where they were; after any other switch it is a tab like
   * every other.
   */
  opened(id, from, { passing = false } = {}) {
    if (from && from !== id) this.openers.set(id, { from, passing });
  }

  /** The user went to another tab. */
  switched(id) {
    for (const [child, o] of [...this.openers]) if (o.passing && child !== id) this.openers.delete(child);
  }

  /** The tab goes somewhere else (an address typed): tabs opened from it before are not "its" tabs any more. */
  moved(id) {
    for (const [child, o] of [...this.openers]) if (o.from === id) this.openers.delete(child);
  }

  childOf(id, from) {
    const o = this.openers.get(id);
    return Boolean(o && !o.passing && o.from === from);
  }

  /** Behind which tab a new one from `from` goes. tabs: in the order of the list. */
  placeAfter(from, tabs) {
    let at = tabs.findIndex((x) => x.id === from);
    if (at < 0) return null;
    while (at + 1 < tabs.length && this.childOf(tabs[at + 1].id, from)) at += 1;
    return tabs[at].id;
  }

  /**
   * The tab to show when `id` closes, or null (then the neighbour).
   * order: all tabs as the sidebar shows them.
   */
  nextAfter(id, order) {
    const ids = order.map((x) => x.id);
    const at = ids.indexOf(id);
    const nearest = (match) => ids.slice(at + 1).find(match) || ids.slice(0, Math.max(0, at)).reverse().find(match) || null;
    const own = nearest((x) => this.childOf(x, id));
    if (own) return own;
    const o = this.openers.get(id);
    if (!o || !ids.includes(o.from)) return null;
    if (!o.passing) {
      const sibling = nearest((x) => this.childOf(x, o.from));
      if (sibling) return sibling;
    }
    return o.from;
  }

  gone(id) {
    this.openers.delete(id);
    this.moved(id);
  }

  // ------------------------------------------------------- closed tabs ---

  /** entry: what is needed to open the tab again (main.js). */
  remember(entry) {
    this.closed.push(entry);
    while (this.closed.length > MAX_CLOSED) this.closed.shift();
  }

  get canReopen() { return this.closed.length > 0; }

  takeClosed() { return this.closed.pop() || null; }

  /** Alias locks, or the user deleted the data of the sites. */
  forgetClosed() { this.closed = []; }
}

/**
 * The list of ids with one tab a place further up or down within its
 * section, or null if it stands at the end already.
 */
function moved(order, id, step, sectionOf) {
  const tab = order.find((x) => x.id === id);
  if (!tab) return null;
  const section = order.filter((x) => sectionOf(x) === sectionOf(tab)).map((x) => x.id);
  const at = section.indexOf(id);
  const to = at + step;
  if (to < 0 || to >= section.length) return null;
  const ids = order.map((x) => x.id);
  const a = ids.indexOf(id);
  const b = ids.indexOf(section[to]);
  [ids[a], ids[b]] = [ids[b], ids[a]];
  return ids;
}

module.exports = { TabFlow, moved, MAX_CLOSED };
