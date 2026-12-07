import { setRecordSink } from '../lib/perfLog.js';
import { createEngineRuntime } from '../services/engineRuntime.js';

// Engine worker: parsing (parse workers) or gte inference + the SQLite index (main engine
// worker). The same runtime serves both; see services/engineRuntime.js.
const post = (message) => self.postMessage(message);
setRecordSink((entry) => post({ type: 'perf', entry }));
const runtime = createEngineRuntime({ post, origin: self.location.origin, loadModule: (url) => import(/* @vite-ignore */ url) });
self.onmessage = (event) => runtime.handle(event.data);
post({ type: 'hello' });
