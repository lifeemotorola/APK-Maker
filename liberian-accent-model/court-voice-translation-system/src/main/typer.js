// Outputs parsed transcript items into whatever app has keyboard focus.
//
// Windows: one long-lived PowerShell process compiles a tiny SendInput wrapper
// once at startup, then types each phrase as Unicode keystrokes. This avoids
// spawning PowerShell per phrase (0.5-2s each on low-end PCs) and never touches
// the user's clipboard. Works in Word, Notepad, browsers, etc.
//
// macOS (and Windows fallback if the helper dies): clipboard paste + key codes.

const { clipboard } = require('electron');
const { exec, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

// ASCII only: Windows PowerShell 5.1 reads BOM-less scripts as ANSI.
const WINDOWS_HELPER_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class Typer {
  [StructLayout(LayoutKind.Sequential)]
  struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)]
  struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)]
  struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)]
  struct INPUT { public uint type; public InputUnion U; }

  [DllImport("user32.dll", SetLastError = true)]
  static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

  const uint EXTENDED = 0x1, KEYUP = 0x2, UNICODE = 0x4;
  const ushort VK_BACK = 0x08, VK_RETURN = 0x0D, VK_SHIFT = 0x10, VK_CONTROL = 0x11, VK_SPACE = 0x20, VK_HOME = 0x24;

  static INPUT Key(ushort vk, ushort scan, uint flags) {
    INPUT i = new INPUT();
    i.type = 1;
    i.U.ki.wVk = vk;
    i.U.ki.wScan = scan;
    i.U.ki.dwFlags = flags;
    return i;
  }

  static void Tap(List<INPUT> l, ushort vk, uint flags) { l.Add(Key(vk, 0, flags)); l.Add(Key(vk, 0, flags | KEYUP)); }

  static void Send(List<INPUT> l) {
    if (l.Count == 0) return;
    INPUT[] a = l.ToArray();
    SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT)));
  }

  public static void TypeText(string s) {
    List<INPUT> l = new List<INPUT>();
    foreach (char c in s) {
      if (c == '\r') continue;
      if (c == '\n') { Tap(l, VK_RETURN, 0); continue; }
      l.Add(Key(0, c, UNICODE));
      l.Add(Key(0, c, UNICODE | KEYUP));
    }
    Send(l);
  }

  public static void KeyAction(string action) {
    List<INPUT> l = new List<INPUT>();
    switch (action) {
      case "enter": Tap(l, VK_RETURN, 0); break;
      case "new_paragraph": Tap(l, VK_RETURN, 0); Tap(l, VK_RETURN, 0); break;
      case "backspace": Tap(l, VK_BACK, 0); break;
      case "space": Tap(l, VK_SPACE, 0); break;
      case "delete_word":
        l.Add(Key(VK_CONTROL, 0, 0)); Tap(l, VK_BACK, 0); l.Add(Key(VK_CONTROL, 0, KEYUP));
        break;
      case "delete_line":
        // Shift+Home selects to line start; Home must be flagged extended or numpad Home is used
        l.Add(Key(VK_SHIFT, 0, 0)); Tap(l, VK_HOME, EXTENDED); l.Add(Key(VK_SHIFT, 0, KEYUP));
        Tap(l, VK_BACK, 0);
        break;
    }
    Send(l);
  }
}
'@

[Console]::Out.WriteLine('READY')
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  if ($line.Length -lt 3) { continue }
  try {
    $arg = $line.Substring(2)
    switch ($line.Substring(0, 1)) {
      'T' { [Typer]::TypeText([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($arg))) }
      'K' { [Typer]::KeyAction($arg) }
    }
  } catch {
    [Console]::Error.WriteLine($_.Exception.Message)
  }
}
`;

const MAX_HELPER_RESTARTS = 3;

let helper = null;
let helperRestarts = 0;
let helperScriptPath = null;

// Sequential queue so clipboard-based output never races itself
let queue = [];
let isOutputting = false;

// Last character we typed in this session; null = unknown (session just started)
let lastChar = null;

function startWindowsHelper() {
  const proc = spawn('powershell.exe', [
    '-NoProfile', '-NoLogo', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperScriptPath
  ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });

  proc.stdout.on('data', (d) => {
    if (d.toString().includes('READY')) console.log('⌨️ Windows typing helper ready.');
  });
  proc.stderr.on('data', (d) => console.error('❌ Typing helper:', d.toString().trim()));
  proc.stdin.on('error', () => {});
  proc.on('error', (err) => console.error('❌ Could not start typing helper:', err));
  proc.on('exit', (code) => {
    if (helper !== proc) return;
    helper = null;
    if (helperRestarts < MAX_HELPER_RESTARTS) {
      helperRestarts++;
      console.log(`🔄 Typing helper exited (code ${code}), restarting...`);
      startWindowsHelper();
    } else {
      console.error('❌ Typing helper keeps exiting; falling back to clipboard paste.');
    }
  });

  helper = proc;
}

function init(userDataDir) {
  if (process.platform !== 'win32') return;
  try {
    helperScriptPath = path.join(userDataDir, 'typer.ps1');
    fs.writeFileSync(helperScriptPath, WINDOWS_HELPER_SCRIPT, 'utf8');
    startWindowsHelper();
  } catch (err) {
    console.error('❌ Typing helper setup failed; using clipboard paste:', err);
  }
}

function shutdown() {
  if (helper) {
    const proc = helper;
    helper = null;
    try { proc.stdin.end(); proc.kill(); } catch (e) {}
  }
}

function resetSession() {
  lastChar = null;
}

// Join phrases naturally: a leading space unless we're at a line start or the
// phrase begins with punctuation, and a capital letter after sentence ends.
function withSpacing(value, attach) {
  if (attach) return value; // the end of a word typed during a pause
  let text = value;
  if (lastChar !== null && /[.?!\n]/.test(lastChar)) {
    text = text.charAt(0).toUpperCase() + text.slice(1);
  }
  const needsSpace = lastChar !== null && !/\s/.test(lastChar) && !/^[.,?!:;)\]]/.test(text);
  return needsSpace ? ' ' + text : text;
}

const CHAR_AFTER_KEY = {
  enter: '\n',
  new_paragraph: '\n',
  delete_line: '\n',
  space: ' ',
  delete_word: ' ', // Ctrl/Option+Backspace usually leaves the cursor after a space
  backspace: 'x'    // unknown, assume we're after a letter
};

function enqueue(items) {
  for (const item of items) {
    if (item.type === 'text') {
      item.output = withSpacing(item.value, item.attach);
      lastChar = item.output.slice(-1);
    } else {
      lastChar = CHAR_AFTER_KEY[item.action] ?? lastChar;
    }
    queue.push(item);
  }
  processQueue();
}

// DICTATION_DRY_RUN=1 logs what would be typed instead of typing (for testing
// without sending keystrokes to whatever app is in front)
const DRY_RUN = process.env.DICTATION_DRY_RUN === '1';

function processQueue() {
  if (DRY_RUN) {
    for (const item of queue.splice(0)) console.log('🧪 Would output:', JSON.stringify(item.output ?? item.action));
    return;
  }
  if (isOutputting || queue.length === 0) return;
  isOutputting = true;
  const item = queue.shift();
  const done = () => {
    isOutputting = false;
    processQueue();
  };
  if (item.type === 'key') return outputKey(item.action, done);
  let text = item.output;
  // Clipboard paste is slow per call, so merge words that queued up meanwhile
  while (!helper && queue.length && queue[0].type === 'text') text += queue.shift().output;
  outputText(text, done);
}

let savedClipboard = null;
let clipboardRestoreTimer = null;

function outputText(text, done) {
  console.log('⌨️ Typing at cursor:', JSON.stringify(text));

  if (helper) {
    // SendInput is synchronous and stdin is ordered, so no waiting needed
    helper.stdin.write('T ' + Buffer.from(text, 'utf8').toString('base64') + '\n');
    return done();
  }

  const pasteCommand = {
    darwin: `osascript -e 'tell application "System Events" to keystroke "v" using command down'`,
    win32: `powershell -NoProfile -Command "(New-Object -ComObject Wscript.Shell).SendKeys('^v')"`
  }[process.platform];
  if (!pasteCommand) return done();

  // Save the user's clipboard once per burst of words and restore it after the
  // burst, so each word doesn't wait for a save/restore cycle
  clearTimeout(clipboardRestoreTimer);
  if (savedClipboard === null) savedClipboard = clipboard.readText();
  clipboard.writeText(text);
  exec(pasteCommand, (err) => {
    if (err) console.error('❌ Paste error:', err);
    // Give the target app a moment to read the clipboard before it changes again
    setTimeout(done, 60);
    clipboardRestoreTimer = setTimeout(() => {
      clipboard.writeText(savedClipboard);
      savedClipboard = null;
    }, 400);
  });
}

const MAC_KEY_COMMANDS = {
  enter: 'key code 36',
  new_paragraph: 'key code 36\' -e \'tell application "System Events" to key code 36',
  backspace: 'key code 51',
  space: 'key code 49',
  delete_word: 'key code 51 using option down',
  delete_line: 'key code 51 using command down'
};

const WIN_SENDKEYS = {
  enter: '{ENTER}',
  new_paragraph: '{ENTER}{ENTER}',
  backspace: '{BS}',
  space: ' ',
  delete_word: '^{BS}',
  delete_line: '+{HOME}{BS}'
};

function outputKey(action, done) {
  console.log(`⚡ Executing Key Action: ${action}`);

  if (helper) {
    helper.stdin.write('K ' + action + '\n');
    return done();
  }

  let command = '';
  if (process.platform === 'darwin' && MAC_KEY_COMMANDS[action]) {
    command = `osascript -e 'tell application "System Events" to ${MAC_KEY_COMMANDS[action]}'`;
  } else if (process.platform === 'win32' && WIN_SENDKEYS[action]) {
    command = `powershell -NoProfile -Command "(New-Object -ComObject Wscript.Shell).SendKeys('${WIN_SENDKEYS[action]}')"`;
  }
  if (!command) return done();

  exec(command, (err) => {
    if (err) console.error(`❌ Error executing key action ${action}:`, err);
    setTimeout(done, 150);
  });
}

module.exports = { init, shutdown, resetSession, enqueue };
