/* Code Studio - Python runner entry. Pyodide 314 only supports module workers, so this
 * module imports the ESM build and then loads the shared runner (worker.js), which uses
 * self.loadPyodide instead of importScripts when it is present. Messages that arrive
 * while the runner is loading are queued and replayed. */
import { loadPyodide } from './vendor/pyodide/pyodide.mjs';
self.loadPyodide = loadPyodide;
self.__csModule = true;
const queue = [];
self.onmessage = (ev) => { queue.push(ev); };
await import('./worker.js');
const handler = self.onmessage;
for (const ev of queue) handler(ev);
