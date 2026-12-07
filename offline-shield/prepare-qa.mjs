import { readFile,writeFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { digest } from './release.mjs';
import { fileURLToPath } from 'node:url';

// Deliberately modifies ONLY a generated developer artifact, never application
// source or the public web build. Server requires explicit --qa and CSP.
const root=resolve(process.argv[2]||'');
if(!process.argv[2]) throw Error('Specify generated workspace directory');
const path=join(root,'workspace.html');
const html=await readFile(path,'utf8');
if(html.includes('shield-qa.js')||html.split('<head>').length!==2) throw Error('Unexpected workspace markup');
const user={id:'usr_shield_qa_only',organizerId:'org_shield_qa_only',email:'shield@example.invalid',name:'Offline Shield TEST'};
const session=JSON.stringify({authMode:'cookie',scope:digest(user.organizerId),user});
const script=`(() => {
  if(location.protocol !== 'http:' || location.hostname !== '127.0.0.1' || !location.pathname.startsWith('/app/')) throw Error('QA is loopback-only');
  sessionStorage.setItem('cp.desktop-web.session', ${JSON.stringify(session)});
  document.addEventListener('DOMContentLoaded',()=>{
    const banner=document.createElement('div');
    banner.id='shield-qa-banner';
    banner.textContent='OFFLINE SHIELD TEST · Synthetic data only · No live publication';
    banner.style.cssText='position:fixed;bottom:0;left:0;right:0;z-index:2147483647;background:#8b3600;color:white;text-align:center;padding:4px;font:12px system-ui;pointer-events:none';
    document.body.append(banner);
  },{once:true});
})();\n`;
await writeFile(join(root,'shield-qa.js'),script,{flag:'wx'});
const fideScript=await readFile(fileURLToPath(new URL('./fide-browser.js',import.meta.url)),'utf8');
await writeFile(join(root,'shield-fide.js'),fideScript,{flag:'wx'});
await writeFile(path,html.replace('<head>','<head>\n<script src="./shield-qa.js?v='+digest(script).slice(0,10)+'"></script>\n<script defer src="./shield-fide.js?v='+digest(fideScript).slice(0,10)+'"></script>'));
console.log('Prepared isolated test workspace (no real authentication or Cloud access)');
