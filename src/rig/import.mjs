/**
 * Generate the private R6 bundle from the user's installed Studio resources.
 * No generated Roblox resources are committed or sent anywhere by this script.
 */
import {readFile,mkdir,writeFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeBundle} from './directory.js';

async function findContent(){
  if (process.env.ROBLOX_CONTENT) return process.env.ROBLOX_CONTENT;
  if (process.platform === 'win32') {
    const versions = join(process.env.LOCALAPPDATA,'Roblox','Versions');
    for (const dir of await readdir(versions)) {
      const root=join(versions,dir);
      if ((await readdir(root).catch(()=>[])).includes('RobloxStudioBeta.exe')) return join(root,'content');
    }
  }
  return '/Applications/RobloxStudio.app/Contents/Resources/content';
}
const content=await findContent();
const read=path=>readFile(join(content,path));
const output=await makeBundle(read);
const path=fileURLToPath(new URL('./assets/',import.meta.url));
// Preserve explicitly supplied optional torso meshes on a fresh Studio import.
const previous=await readFile(join(path,'Rayro-R6.json'),'utf8').then(JSON.parse).catch(()=>({}));
for (const [key,source] of [['woman',process.env.ROBLOX_WOMAN_MESH],['girl',process.env.ROBLOX_GIRL_MESH]]) {
  if(!source){
    if(previous.format===output.format&&typeof previous[key]==='string') output[key]=previous[key];
    continue;
  }
  const mesh=await readFile(source);
  if(!mesh.subarray(0,8).equals(Buffer.from('version '))) throw Error('Maillage incorrect : '+key);
  output[key]=mesh.toString('base64');
}
await mkdir(path,{recursive:true});
await writeFile(join(path,'Rayro-R6.json'), JSON.stringify(output));
console.log('R6 importé depuis Roblox Studio : '+join(path,'Rayro-R6.json'));
