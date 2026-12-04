/* Code Studio - Brainfuck interpreter (30,000 wrapping byte cells).
 * Input (,) reads bytes from io.readLine() lines (a newline is appended to
 * each line); at end of input the cell is set to 0, so the echo idiom ,[.,] stops.
 * run(code, io) -> exit code
 */
(function (root) {
  'use strict';
  function compile(code) {
    const ops = []; const stack = [];
    for (let i = 0; i < code.length; i++) {
      const c = code[i];
      if ('+-<>'.includes(c)) {
        let n = 1;
        while (code[i + 1] === c) { n++; i++; }
        ops.push({ op: c, n });
      } else if (c === '.' || c === ',') ops.push({ op: c });
      else if (c === '[') {
        // [-] clear loop
        if (code[i + 1] === '-' && code[i + 2] === ']') { ops.push({ op: '0' }); i += 2; continue; }
        stack.push(ops.length); ops.push({ op: '[', j: -1, at: i });
      } else if (c === ']') {
        if (!stack.length) throw new Error('unmatched ] at position ' + (i + 1));
        const o = stack.pop(); ops[o].j = ops.length; ops.push({ op: ']', j: o });
      }
    }
    if (stack.length) throw new Error('unmatched [ at position ' + (ops[stack.pop()].at + 1));
    return ops;
  }
  function run(code, io) {
    let ops;
    try { ops = compile(code); } catch (e) { io.out('Error: ' + e.message + '\n'); return 1; }
    const mem = new Uint8Array(30000);
    let p = 0; let pending = []; let outBuf = '';
    const flush = () => { if (outBuf) { io.out(outBuf); outBuf = ''; } };
    let steps = 0;
    for (let pc = 0; pc < ops.length; pc++) {
      const o = ops[pc];
      switch (o.op) {
        case '+': mem[p] = (mem[p] + o.n) & 255; break;
        case '-': mem[p] = (mem[p] - o.n) & 255; break;
        case '>': p += o.n; if (p >= 30000) { flush(); io.out('\nError: pointer moved past cell 29999\n'); return 1; } break;
        case '<': p -= o.n; if (p < 0) { flush(); io.out('\nError: pointer moved below cell 0\n'); return 1; } break;
        case '0': mem[p] = 0; break;
        case '.': outBuf += String.fromCharCode(mem[p]); if (outBuf.length > 512 || mem[p] === 10) flush(); break;
        case ',': {
          if (!pending.length) {
            flush();
            const line = io.readLine();
            if (line !== null) pending = Array.from(new TextEncoder().encode(line + '\n'));
          }
          mem[p] = pending.length ? pending.shift() : 0;
          break;
        }
        case '[': if (!mem[p]) pc = o.j; break;
        case ']': if (mem[p]) pc = o.j; break;
      }
      if (++steps > 5e9) { flush(); io.out('\nError: step limit reached\n'); return 1; }
    }
    flush();
    return 0;
  }
  const api = { run, compile };
  root.Brainfuck = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
