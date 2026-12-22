// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// ============================================================================
// YouTube Helpers
// ============================================================================

const YouTubeAPI = {
  extractVideoID(input) {
    // Watch pages (v anywhere in the address), short links, Shorts, live
    // streams and embeds, on any YouTube host (m., music., www.)
    const patterns = [
      /(?:youtu\.be\/|youtube\.com\/(?:watch\/?\?(?:[^#\s]*&)?v=|(?:shorts|live|embed)\/))([a-zA-Z0-9_-]{11})(?![a-zA-Z0-9_-])/,
      /^([a-zA-Z0-9_-]{11})$/ // Direct video ID
    ];

    for (const pattern of patterns) {
      const match = input.match(pattern);
      if (match) return match[1];
    }

    return null;
  }
};
