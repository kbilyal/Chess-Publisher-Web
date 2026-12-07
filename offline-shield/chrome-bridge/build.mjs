import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const target=resolve(process.argv[2]||'');
if(!process.argv[2])throw Error('Provide output directory');
const here=new URL('./',import.meta.url);
const source=await readFile(new URL('../../deploy/public-site/desktop-web/shield-connect.mjs',here),'utf8');
// Exactly the same Web adapter. Wrap it in a lexical scope for classic
// content-script execution. Do not duplicate its account/snapshot logic.
if(source.split('export async function readCurrentCloud').length!==2)throw Error('Shared adapter signature changed');
const script='(()=>{\n'+source.replace('export async function readCurrentCloud','async function readCurrentCloud')+'\n})();\n';
await mkdir(target,{recursive:true});
await copyFile(new URL('manifest.json',here),join(target,'manifest.json'));
await writeFile(join(target,'connect.js'),script);
