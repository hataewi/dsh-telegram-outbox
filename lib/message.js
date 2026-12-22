/** Telegram's sendMessage limit, measured in UTF-16 code units. */
export const MAX_MESSAGE_UNITS = 4096;

/**
 * Split a message into Telegram-sized parts without breaking surrogate pairs.
 * Prefers a newline, then any whitespace, near the end of a part. Joining the
 * returned parts always reproduces the original text exactly.
 *
 * @param {string} text
 * @param {number} [maxUnits]
 * @returns {string[]}
 */
export function splitMessage(text, maxUnits = MAX_MESSAGE_UNITS) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  if (!Number.isSafeInteger(maxUnits) || maxUnits < 2) {
    throw new RangeError('maxUnits must be an integer of at least 2');
  }
  if (text.length <= maxUnits) return [text];

  const points = Array.from(text);
  const chunks = [];
  let rest = points;
  while (rest.length > 0) {
    let take = 0;
    let units = 0;
    while (take < rest.length) {
      const size = rest[take].length;
      if (units + size > maxUnits) break;
      units += size;
      take += 1;
    }
    if (take === 0) take = 1;
    if (take < rest.length) {
      const floor = Math.floor(take * 0.75);
      let splitAt = -1;
      for (let i = take - 1; i >= floor; i -= 1) {
        if (rest[i] === '\n') { splitAt = i + 1; break; }
      }
      if (splitAt < 0) {
        for (let i = take - 1; i >= floor; i -= 1) {
          if (/\s/.test(rest[i])) { splitAt = i + 1; break; }
        }
      }
      if (splitAt > 0) take = splitAt;
    }
    chunks.push(rest.slice(0, take).join(''));
    rest = rest.slice(take);
  }
  return chunks;
}
