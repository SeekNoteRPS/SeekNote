import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
const root=resolve(process.env.SDK_FOLDER ?? '../../output/SeekNote_接口插件');
const {createDocMiddleware}=await import(pathToFileURL(root+'/server/index.mjs').href);
const parse=createDocMiddleware({path:'/vendor/seeknote/api/parse-doc'});
const mime={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.wasm':'application/wasm','.html':'text/html; charset=utf-8'};
createServer((req,res)=>parse(req,res,()=>{
 const name=new URL(req.url,'http://localhost').pathname;
 if(name==='/') {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><meta charset="utf-8"><title>另一个项目</title><style>body{font:16px/1.7 system-ui;max-width:1000px;margin:30px auto;padding:20px;background:#faf9f5}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>另一个项目的独立接入验收</h1><p>本网页只加载 /vendor/seeknote/ 下的插件文件，不提供原 SeekNote 源码。</p><pre id="result">等待插件验收</pre>');return;}
 if(!name.startsWith('/vendor/seeknote/')) {res.writeHead(404);res.end('Original SeekNote paths are unavailable');return;}
 let rel;try {rel=decodeURIComponent(name.slice('/vendor/seeknote/'.length));}catch{res.writeHead(400);res.end();return;}
 const file=resolve(root,rel);if(!file.startsWith(root+sep)){res.writeHead(403);res.end();return;}
 let stat;try{stat=statSync(file);}catch{}if(!stat?.isFile()){res.writeHead(404);res.end();return;}
 res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream','Content-Length':stat.size});if(req.method==='HEAD'){res.end();return;}createReadStream(file).on('error',()=>res.destroy()).pipe(res);
})).listen(5188,'127.0.0.1',()=>console.log('External host http://127.0.0.1:5188, ONLY standalone plugin folder is served'));
