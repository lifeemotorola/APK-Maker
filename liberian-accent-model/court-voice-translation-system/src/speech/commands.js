// Spoken commands and punctuation, shared by the live committer.

// `embedded` phrases are unusual in normal speech, so they fire anywhere in a
// sentence. `standalone` ones are common words ("enter the room", "outer space")
// and only fire when they are the whole phrase.
const KEY_COMMANDS = [
  { action: 'delete_word', label: 'DELETE WORD', embedded: ['delete previous word', 'delete word', 'erase word', 'scratch word'] },
  { action: 'delete_line', label: 'DELETE LINE', embedded: ['delete paragraph', 'delete line'], standalone: ['clear paragraph', 'clear line'] },
  { action: 'backspace', label: 'BACKSPACE', standalone: ['backspace', 'delete character', 'delete char'] },
  { action: 'new_paragraph', label: 'NEW PARAGRAPH', embedded: ['new paragraph'], standalone: ['double enter'] },
  { action: 'enter', label: 'ENTER', embedded: ['new line', 'newline'], standalone: ['next line', 'enter'] },
  { action: 'space', label: 'SPACE', standalone: ['space bar', 'spacebar', 'space'] }
];

// `endOnly` words have normal meanings ("a period of time"), so they only
// become punctuation at the end of a phrase.
const PUNCTUATION = [
  { mark: ',', words: ['comma'] },
  { mark: '?', words: ['question mark', 'questionmark'] },
  { mark: '!', words: ['exclamation mark', 'exclamation point', 'exclamationmark'] },
  { mark: ';', words: ['semicolon', 'semi colon'] },
  { mark: '.', words: ['full stop', 'fullstop'] },
  { mark: '.', words: ['period'], endOnly: true },
  { mark: ':', words: ['colon'], endOnly: true }
];

module.exports = { KEY_COMMANDS, PUNCTUATION };
