// Turns the recognizer's growing hypothesis into words typed one at a time.
//
// The streaming model only ever appends to its output, so a word is final as
// soon as the next word starts (or the speaker pauses). Each such word is
// typed immediately instead of waiting for the whole phrase.
//
// - Punctuation/capitals come from the punctuation model run on the whole
//   phrase so far. A word's trailing mark ("Hello," ) depends on the word after
//   it, so it is typed just before the next word, i.e. one word behind.
// - Words that could begin a command or correction ("new" -> "new line",
//   "pick" -> "pick in") wait until the next word decides it.
//
// Output items: { type: 'text', value, attach? } | { type: 'key', action, label }
// (`attach`: glue to the previous text with no space.)

const { KEY_COMMANDS, PUNCTUATION } = require('./commands');

const TRAILING_PUNCT = /[.,?!:;]+$/;

function buildPatterns(correctionsJson) {
  const patterns = [];
  const add = (phrase, props) => {
    const words = phrase.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (words.length) patterns.push({ words, ...props });
  };

  for (const cmd of KEY_COMMANDS) {
    for (const p of cmd.embedded || []) add(p, { kind: 'key', action: cmd.action, label: cmd.label });
    for (const p of cmd.standalone || []) add(p, { kind: 'key', action: cmd.action, label: cmd.label, standalone: true });
  }
  for (const { mark, words, endOnly } of PUNCTUATION) {
    for (const p of words) add(p, { kind: 'punct', mark, endOnly: !!endOnly });
  }
  for (const [heard, fixed] of Object.entries(correctionsJson || {})) {
    if (heard.startsWith('_') || typeof fixed !== 'string') continue; // "_comment" keys
    add(heard, { kind: 'fix', fixed });
  }
  return patterns;
}

class LiveCommitter {
  /**
   * @param {object} opts
   * @param {object} [opts.corrections] corrections.json contents
   * @param {(text: string) => string} [opts.punctuate] adds punctuation/casing
   */
  constructor({ corrections, punctuate } = {}) {
    this.patterns = buildPatterns(corrections);
    this.corrections = this.patterns.filter((p) => p.kind === 'fix').length;
    this.punctuate = punctuate || null;
    this.reset();
  }

  reset() {
    this.done = 0;            // raw words already handled
    this.lastTextWord = -1;   // index of the last word typed as text (owes a trailing mark)
    this.lastTextRaw = null;  // that word as it was when typed (for late extensions)
    this.pendingWords = [];
  }

  /** Uncommitted words, for showing in the UI. */
  pending() {
    return this.pendingWords.join(' ');
  }

  /**
   * @param {string} rawText the recognizer's current hypothesis for this phrase
   * @param {object} opts
   * @param {boolean} [opts.final] phrase ended (pause/stop): commit everything
   * @param {boolean} [opts.includeLast] speaker paused: treat the last word as complete
   */
  update(rawText, { final = false, includeLast = false } = {}) {
    const words = rawText.toLowerCase().split(/\s+/).filter(Boolean);
    const items = [];
    const complete = final || includeLast ? words.length : Math.max(0, words.length - 1);

    // A word typed during a pause can still grow ("monro" -> "monrovia")
    const j = this.lastTextWord;
    if (j >= 0 && j === this.done - 1 && words[j] && words[j] !== this.lastTextRaw && words[j].startsWith(this.lastTextRaw)) {
      items.push({ type: 'text', value: words[j].slice(this.lastTextRaw.length), attach: true });
      this.lastTextRaw = words[j];
    }

    let cased = null;
    const casedWords = () => {
      if (cased === null) {
        cased = false;
        if (this.punctuate && words.length) {
          const out = this.punctuate(words.join(' ')).split(/\s+/).filter(Boolean);
          if (out.length === words.length) cased = out; // only trust a 1:1 word alignment
        }
      }
      return cased;
    };

    const flushTrailing = (atPhraseEnd = false) => {
      if (this.lastTextWord < 0) return;
      const out = casedWords();
      let mark = out && out[this.lastTextWord] ? (out[this.lastTextWord].match(TRAILING_PUNCT) || [''])[0] : '';
      // "yesterday," at a pause looks broken: only sentence-ending marks end a phrase
      if (atPhraseEnd) mark = mark.replace(/[,;:]/g, '');
      if (mark) items.push({ type: 'text', value: mark });
      this.lastTextWord = -1;
    };

    let i = this.done;
    while (i < complete) {
      const match = this.matchAt(words, i, complete, final);
      if (match === 'wait') break;

      if (match && match.kind === 'key') {
        flushTrailing();
        items.push({ type: 'key', action: match.action, label: match.label });
        i += match.words.length;
      } else if (match && match.kind === 'punct') {
        // A spoken mark replaces whatever the punctuation model would have added
        this.lastTextWord = -1;
        items.push({ type: 'text', value: match.mark });
        i += match.words.length;
      } else {
        flushTrailing();
        const len = match ? match.words.length : 1;
        const out = casedWords();
        const modelWord = out ? out[i].replace(TRAILING_PUNCT, '') : words[i];
        let value = modelWord;
        if (match) {
          // Correction: keep the model's sentence-start capital
          value = /^[A-Z]/.test(modelWord) ? match.fixed.charAt(0).toUpperCase() + match.fixed.slice(1) : match.fixed;
        }
        items.push({ type: 'text', value });
        this.lastTextWord = i + len - 1;
        this.lastTextRaw = words[i + len - 1];
        i += len;
      }
    }
    this.done = i;

    if (final) {
      flushTrailing(true);
      this.reset();
    } else {
      this.pendingWords = words.slice(this.done);
    }
    return items;
  }

  // Returns the pattern starting at words[i], null for a plain word, or
  // 'wait' if more words are needed to decide.
  matchAt(words, i, complete, final) {
    const avail = complete - i;
    let best = null;
    for (const p of this.patterns) {
      const n = Math.min(p.words.length, avail);
      let ok = true;
      for (let k = 0; k < n; k++) {
        if (p.words[k] !== words[i + k]) { ok = false; break; }
      }
      if (!ok) continue;

      if (p.words.length > avail) {
        if (!final) return 'wait'; // could still become this pattern
        continue;
      }
      const endsPhrase = i + p.words.length === complete;
      if (p.standalone) {
        if (i !== 0) continue;
        if (!final) {
          if (endsPhrase) return 'wait'; // the phrase may end here
          continue;
        }
        if (!endsPhrase) continue;
      }
      if (p.endOnly) {
        if (!endsPhrase) continue;
        if (!final) return 'wait';
      }
      if (!best || p.words.length > best.words.length) best = p;
    }
    return best;
  }
}

module.exports = { LiveCommitter };
