import { createServer } from 'node:http';
import { readFile, lstat } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';
import { digest, verifyRelease } from './release.mjs';

const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.zip':'application/zip'};

const qaCsp = "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; worker-src 'self' blob:; img-src 'self' data: blob:; font-src 'self' data:; frame-src 'self' blob:; object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'";
export async function createShield({root, manifestHash, port = 8789, qa = false, fideStore = null, accountBridge = null}) {
  root = resolve(root);
  const manifest = await verifyRelease(root,manifestHash);
  const files = new Map(manifest.files.map(f => [f.path,f.sha256]));
  if (qa !== files.has('shield-qa.js')) throw Error('QA package and server mode must match');
  const server = createServer(async (req,res) => {
    const reply = (status, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer', ...(qa ? {'Content-Security-Policy':qaCsp} : {})});
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    try {
      const boundPort = server.address().port;
      if (req.headers.host !== '127.0.0.1:' + boundPort) return reply(403,'Invalid host');
      
      if (!req.url.startsWith('/') || req.url.startsWith('//')) return reply(400,'Invalid path');
      const path = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
      if(accountBridge && await accountBridge(req,res,path))return;
      if (!['GET','HEAD'].includes(req.method)) return reply(405,'Read-only package host');
      if(accountBridge&&path==='/shield/connect')return reply(200,await readFile(new URL('./connect.html',import.meta.url)),types['.html']);
      if (path === '/shield/health') return reply(200,JSON.stringify({ok:true,release:manifest.release,mode:qa?'isolated-qa':'package-host-only',tournamentReady:false,pid:process.pid,launchId:process.env.CP_SHIELD_LAUNCH_ID||null}),types['.json']);
      if (path === '/shield/fide/status') return reply(200,JSON.stringify({active:fideStore?.status()||null}),types['.json']);
      const fideMatch=/^\/shield\/fide\/([a-f0-9]{64})\/(std|rapid|blitz)\.zip$/.exec(path);
      if(fideMatch){
        const bytes=await fideStore?.archive(fideMatch[1],fideMatch[2]);
        return bytes?reply(200,bytes,types['.zip']):reply(404,'Rating list unavailable');
      }
      if (path === '/') { res.writeHead(302,{Location:qa?'/app/workspace.html':'/app/','Cache-Control':'no-store'}); return res.end(); }
      if (!path.startsWith('/app/')) return reply(404,'Not found');
      const asset = path.slice(5) || 'index.html';
      if (!files.has(asset)) return reply(404,'Asset not in verified release');
      const full = join(root,asset);
      if (!(await lstat(full)).isFile()) return reply(503,'Invalid release asset');
      const bytes = await readFile(full);
      if (digest(bytes) !== files.get(asset)) return reply(503,'Release integrity failure');
      return reply(200,bytes,types[extname(asset)] || 'application/octet-stream');
    } catch { if (!res.headersSent) reply(400,'Invalid or unavailable asset'); else res.destroy(); }
  });
  await new Promise((ok,fail) => {
    server.once('error',fail);
    server.listen(port,'127.0.0.1',() => {server.removeListener('error',fail);ok();});
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [root, manifestHash, port = '8789', mode] = process.argv.slice(2);
  if (!root || !manifestHash) throw Error('Usage: node offline-shield/server.mjs GENERATED_APP_DIRECTORY TRUSTED_MANIFEST_SHA256 [PORT]');
  const cacheDir=process.env.CP_SHIELD_FIDE_DIR;
  const fideStore=cacheDir?await (await import('./fide-store.mjs')).createFideStore({dir:cacheDir}):null;
  const accountDir=process.env.CP_SHIELD_ACCOUNT_DIR,token=process.env.CP_SHIELD_ACCOUNT_TOKEN,accountKey=process.env.CP_SHIELD_ACCOUNT_KEY;
  delete process.env.CP_SHIELD_ACCOUNT_KEY;
  const accountBridge=accountDir&&token?await (await import('./account-bridge.mjs')).createAccountBridge({dir:accountDir,token,key:Buffer.from(accountKey||'','base64')}):null;
  const server = await createShield({root,manifestHash,port:Number(port),qa:mode==='--qa',fideStore,accountBridge});
  if(fideStore){
    const check=()=>fideStore.check().catch(e=>console.warn('FIDE refresh deferred:',e.message));
    setTimeout(check,3000).unref();
    setInterval(check,3600000).unref();
  }
  console.log('Offline Shield package host: http://127.0.0.1:' + server.address().port + '/app/');
  console.log('Phase 1 only: offline authentication, tournament data and cloud sync are not connected.');
  const parent=Number(process.env.CP_SHIELD_PARENT_PID||0);
  if (Number.isSafeInteger(parent) && parent>1) {
    // A force-quit of the native launcher must not leave the test port occupied.
    const watchParent=setInterval(()=>{
      if(process.ppid!==parent){clearInterval(watchParent);server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),1000).unref();}
    },1000);
    watchParent.unref();
  }
}
