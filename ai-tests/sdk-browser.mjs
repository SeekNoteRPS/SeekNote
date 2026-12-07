import { chromium } from '@playwright/test';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
await mkdir('ai-tests/results/plugin',{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});
const requests=[];const errors=[];page.on('request',(r)=>requests.push(r.url()));page.on('pageerror',(e)=>errors.push(e.message));
try{
 await page.goto('http://127.0.0.1:5188/');
 const files=await Promise.all(['sample.txt','sample.md','two-pages.pdf','legacy.doc','budget.docx','slides.pptx','metrics.xlsx','long.txt','bad.doc'].map(async(name)=>({fileName:name,bytes:[...await readFile(new URL('./fixtures/'+name,import.meta.url))]})));
 const report=await page.evaluate(async(files)=>{
  const {createSeekNote,apiVersion}=await import('/vendor/seeknote/seeknote.js');
  const events=[];const plugin=createSeekNote({onProgress:(e)=>events.push(e)});
  const inputs=files.map((f)=>({fileName:f.fileName,bytes:new Uint8Array(f.bytes)}));
  const results=await plugin.importFiles({spaceId:'external-app',files:inputs});
  if(results.filter((x)=>x.ok).length!==8)throw new Error('Mixed batch failed: '+JSON.stringify(results));
  if(results.at(-1).error.code!=='parse_failed')throw new Error('Bad DOC did not fail explicitly');
  const hits=[];
  for(const [query,needle,kind,field,value] of [
   ['What is the lunar archive access code?','ORBIT-729','pdf','page',2],
   ['What is the Orion spectrometer budget?','73921','docx','row',2],
   ['What is the legacy access sentence?','LEGACY-592','doc','kind','doc'],
   ['What is the Neptune telescope passphrase?','NEPTUNE-843','pptx','slide',3],
   ['What is the lunar retention metric?','48271','xlsx','range','A2:B2'],
  ]){
   const result=await plugin.search({spaceId:'external-app',query,limit:5});const hit=result.find((h)=>h.text.includes(needle));
   if(!hit||hit.source.kind!==kind||hit.source[field]!==value)throw new Error('Source mismatch '+query+' '+JSON.stringify(result));hits.push({fileName:hit.fileName,source:hit.source,score:hit.score,text:hit.text});
  }
  await plugin.importFiles({spaceId:'external-app',files:[inputs.find((f)=>f.fileName==='budget.docx')]});
  if(plugin.listDocuments({spaceId:'external-app'}).length!==8)throw new Error('Retry duplicated document');
  if(plugin.listDocuments({spaceId:'other-space'}).length!==0||plugin.listDocuments({spaceId:'external-app',precision:'FP16'}).length!==0)throw new Error('Isolation failed');
  if(!events.some((e)=>e.processed>0&&e.processed<e.chunks))throw new Error('Intermediate progress missing');
  plugin.registerConnector({id:'external-notes',apiVersion:1,extensions:['.note'],extract:({bytes})=>({sections:[{sectionPath:['External connector'],text:new TextDecoder().decode(bytes)}]})});
  const parsed=await plugin.parse({fileName:'test.note',bytes:new TextEncoder().encode('portable connector body')});if(parsed[0].text!=='portable connector body')throw new Error('Custom connector failed');
  const second=createSeekNote();if(second.listDocuments({spaceId:'external-app'}).length)throw new Error('Instance leakage');await second.dispose();
  plugin.deleteSpace('external-app');let deleted=false;try{plugin.listDocuments({spaceId:'external-app'});}catch(e){deleted=e.code==='space_deleted';}if(!deleted)throw new Error('Space delete failed');
  await plugin.dispose();let disposed=false;try{plugin.search({query:'x'});}catch(e){disposed=e.code==='plugin_disposed';}if(!disposed)throw new Error('Dispose failed');
  const report={apiVersion,engine:'real local multilingual-e5-small INT8, 384 dimensions',successfulFiles:results.filter((x)=>x.ok).length,failedFile:results.at(-1),hits,intermediateProgress:true,independentConnector:true,deduplication:true,instanceSpacePrecisionIsolation:true,deleted,disposed,events};
  document.querySelector('#result').textContent=JSON.stringify({...report,events:events.filter((e)=>e.stage==='done'||e.stage==='error')},null,2);return report;
 },files);
 assert.deepEqual(errors,[]);assert.ok(requests.some((u)=>u.includes('/vendor/seeknote/models/multilingual-e5-small/onnx/model_quantized.onnx')));
 assert.ok(requests.every((u)=>u.startsWith('http://127.0.0.1:5188/')||u.startsWith('blob:')||u.startsWith('data:')),'External network request');
 assert.ok(!requests.some((u)=>u.includes('/src/')||u.includes('/extensions/')),'Original app paths requested');
 assert.ok(requests.every((u)=>u==='http://127.0.0.1:5188/'||u.startsWith('http://127.0.0.1:5188/vendor/seeknote/')||u.startsWith('blob:')||u.startsWith('data:')),'Resource escaped the plugin mount directory');
 report.requests=requests;report.pageErrors=errors;report.completedAt=new Date().toISOString();
 await writeFile('ai-tests/results/plugin/external-host.json',JSON.stringify(report,null,2));await page.screenshot({path:'ai-tests/results/plugin/external-host.png',fullPage:true});console.log('Standalone plugin in an unrelated subdirectory host: real E5 and all formats passed');
}catch(e){await page.screenshot({path:'ai-tests/results/plugin/failure.png',fullPage:true}).catch(()=>{});await writeFile('ai-tests/results/plugin/failure.txt',e.stack+'\n'+errors.join('\n')+'\n'+requests.join('\n'));throw e;}finally{await browser.close();}
