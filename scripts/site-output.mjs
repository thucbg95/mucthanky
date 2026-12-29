import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const projectRoot=fileURLToPath(new URL('../',import.meta.url));
export const manifestPath=path.join(projectRoot,'.site-files.json');
const reserved=new Set(['.git','.wrangler','.build-output','.pages-upload','node_modules','dist','public','src','scripts','functions','db','reports','sync','package.json','package-lock.json','BUILD.cmd','AGENTS.md','README.md','README-backend.md']);

export function sitePath(relative){
  if(typeof relative!=='string'||relative.includes('\\')||relative.split('/').some(part=>!part||part==='.'||part==='..')||path.isAbsolute(relative)||reserved.has(relative.split('/')[0])||relative.startsWith('.'))throw new Error('Invalid website path: '+relative);
  const resolved=path.resolve(projectRoot,relative);
  if(!resolved.startsWith(projectRoot))throw new Error('Website path leaves the project');
  return resolved;
}

export function readSiteFiles(){
  const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
  if(manifest.version!==1||!Array.isArray(manifest.files)||!manifest.files.includes('index.html'))throw new Error('Run BUILD.cmd first: missing website file list');
  for(const file of manifest.files)sitePath(file);
  return manifest.files;
}

export function publishSite(staging){
  const staged=path.resolve(staging);
  if(staged!==path.join(projectRoot,'.build-output'))throw new Error('Unexpected build directory');
  const files=[];
  const visit=dir=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isSymbolicLink())throw new Error('Links are not website files');if(entry.isDirectory())visit(file);else files.push(path.relative(staged,file).split(path.sep).join('/'));}};
  visit(staged);
  files.sort();
  const previous=fs.existsSync(manifestPath)?readSiteFiles():[];
  const owned=new Set(previous);
  for(const file of files){const target=sitePath(file);if(fs.existsSync(target)&&!owned.has(file))throw new Error('Build would overwrite an existing project file: '+file);}
  for(const file of files){const target=sitePath(file),source=path.join(staged,file);if(fs.existsSync(target)&&fs.readFileSync(source).equals(fs.readFileSync(target)))continue;fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(source,target);}
  const current=new Set(files);
  for(const file of previous){if(current.has(file))continue;const target=sitePath(file);if(fs.existsSync(target))fs.unlinkSync(target);let dir=path.dirname(target);while(dir!==projectRoot&&fs.existsSync(dir)&&fs.readdirSync(dir).length===0){fs.rmdirSync(dir);dir=path.dirname(dir);}}
  fs.writeFileSync(manifestPath,JSON.stringify({version:1,files},null,2)+'\n');
  fs.rmSync(staged,{recursive:true,force:true});
  return files.length;
}
