// Package the already-built root website. Never generate pages or change data here.
import fs from 'node:fs';
import path from 'node:path';
import {projectRoot,readSiteFiles,sitePath} from './site-output.mjs';

const files=readSiteFiles();
for(const file of files){const stat=fs.lstatSync(sitePath(file));if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Invalid website file: '+file);}
const output=path.join(projectRoot,'.pages-upload');
fs.rmSync(output,{recursive:true,force:true});
for(const file of files){const target=path.join(output,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(sitePath(file),target);}
console.log(`Packaged ${files.length} prebuilt website files. No site build was run.`);
