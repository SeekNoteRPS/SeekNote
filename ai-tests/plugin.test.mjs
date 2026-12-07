import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeekNote } from '../plugins/seeknote-sdk/src/index.js';
const bytes = (text) => new TextEncoder().encode(text);
const file = (name, text) => ({ fileName: name, bytes: bytes(text) });
const provider = async () => ({ countTokens: (s) => s.length / 3, encode: async () => [1, ...Array(383).fill(0)] });
test('plugin public API handles mixed batch, deduplication and query limits', async () => {
 const plugin = createSeekNote({ embedder: provider });
 const result = await plugin.importFiles({ files: [file('a.txt', 'A'.repeat(5000)), file('bad.exe','bad')] });
 assert.equal(result[0].ok, true);assert.equal(result[1].error.code, 'unsupported_type');
 await plugin.importFiles({ files: [file('a.txt', 'A'.repeat(5000))] });assert.equal(plugin.listDocuments().length, 1);
 const hits = await plugin.search({ query: 'test', limit: 5 });assert.equal(hits.length, 5);assert.equal('embedding' in hits[0], false);
 await plugin.dispose();assert.throws(() => plugin.search({ query:'x' }), { code:'plugin_disposed' });
});
test('plugin instances, spaces and precisions have isolated indices', async () => {
 const a = createSeekNote({ embedder: provider });const b = createSeekNote({ embedder: provider });
 await a.importFiles({ spaceId:'a', files:[file('x.txt','value')] });
 assert.equal(a.listDocuments({spaceId:'a',precision:'FP16'}).length,0);assert.equal(a.listDocuments({spaceId:'b'}).length,0);assert.equal(b.listDocuments({spaceId:'a'}).length,0);
 a.removeDocument({spaceId:'a',documentId:a.listDocuments({spaceId:'a'})[0].documentId});assert.equal(a.listDocuments({spaceId:'a'}).length,0);
 await a.dispose();await b.dispose();
});
test('custom connector is registered through the public interface', async () => {
 const plugin = createSeekNote({ embedder: provider });
 plugin.registerConnector({ id:'portable-notes',apiVersion:1,extensions:['.note'],extract:({bytes})=>({sections:[{sectionPath:['Custom'],text:new TextDecoder().decode(bytes)}]}) });
 assert.deepEqual((await plugin.parse(file('x.note','portable body')))[0].sectionPath,['Custom']);
 assert.throws(()=>plugin.registerConnector({id:'portable-notes',apiVersion:1,extensions:['.note'],extract:()=>({sections:[]})}),{code:'connector_conflict'});
 await plugin.dispose();
});
test('deleted space rejects an in-flight plugin commit', async () => {
 let resume;let started;
 const gate=new Promise((r)=>{resume=r;});const entered=new Promise((r)=>{started=r;});
 const plugin=createSeekNote({embedder:async()=>({countTokens:()=>1,encode:async()=>{started();await gate;return [1,...Array(383).fill(0)];}})});
 const pending=plugin.importFiles({spaceId:'deleted',files:[file('x.txt','value')]});await entered;plugin.deleteSpace('deleted');resume();
 assert.equal((await pending)[0].error.code,'space_deleted');assert.throws(()=>plugin.listDocuments({spaceId:'deleted'}),{code:'space_deleted'});await plugin.dispose();
});
test('observer errors do not turn a successful plugin commit into a failure', async () => {
 const plugin=createSeekNote({embedder:provider,onProgress:()=>{throw new Error('observer failure');}});
 assert.equal((await plugin.importFiles({files:[file('x.txt','value')]}))[0].ok,true);assert.equal(plugin.listDocuments().length,1);await plugin.dispose();
});
test('plugin validates input and forwards a supplied local DOC parser', async () => {
 const plugin=createSeekNote({embedder:provider,docParser:async()=>({sections:[{sectionPath:[],text:'external DOC text',source:{kind:'doc',paragraph:1}}]})});
 assert.equal((await plugin.parse(file('x.doc','bytes')))[0].source.kind,'doc');
 assert.throws(()=>plugin.importFiles({files:[],precision:'bad'}),{code:'invalid_precision'});
 assert.throws(()=>plugin.search({query:'x',limit:0}),{code:'invalid_input'});await plugin.dispose();
});
