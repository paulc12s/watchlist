// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// Net: what every client of an outside service needs (OMDb, TMDB, Wikipedia)
// ============================================================================

const Net = {
  // Runs work(signal), aborting its requests if it takes longer than ms: it
  // then rejects with an AbortError. Reading the answer counts, not just
  // waiting for it to start
  async within(ms, work) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      return await work(controller.signal);
    } finally {
      clearTimeout(timer);
    }
  },

  // task(item) for every item, size at a time; resolves to the results in the
  // items' order. The first failure rejects, and nothing more is started: with
  // a bad key or no connection, the rest would only fail too
  async pool(items, size, task) {
    const results = [];
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const at = next++;
        try {
          results[at] = await task(items[at]);
        } catch (error) {
          next = items.length;
          throw error;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
    return results;
  }
};
