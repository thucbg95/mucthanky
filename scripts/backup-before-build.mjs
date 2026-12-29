import {execFileSync} from 'node:child_process';
import {projectRoot} from './site-output.mjs';

if(process.platform!=='win32')throw new Error('Build this website on the Windows PC using BUILD.cmd. Cloudflare must only run scripts/prepare-pages.mjs.');
const command=String.raw`
$ErrorActionPreference='Stop'
$backupRoot='D:\My Website\MUCTHANKY\Backup'
New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null
$existing=@(Get-ChildItem -LiteralPath $backupRoot -Filter '*.zip' -File | Where-Object {$_.BaseName -match '^\d+_'})
[int]$next=1+(($existing | ForEach-Object {[int]($_.BaseName.Split('_')[0])} | Measure-Object -Maximum).Maximum)
$target=Join-Path $backupRoot ('{0:D3}_{1}_truoc-build-local.zip' -f $next,(Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'))
$inputs=@(Get-ChildItem -LiteralPath $env:MTK_BUILD_PROJECT -Force | Where-Object {$_.Name -notin @('.git','.wrangler','node_modules','.build-output','.pages-upload','dist')})
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[System.IO.Compression.ZipFile]::Open($target,[System.IO.Compression.ZipArchiveMode]::Create)
try {
  $projectPrefix=$env:MTK_BUILD_PROJECT.TrimEnd('\')+'\'
  foreach($inputItem in $inputs){
    $files=if($inputItem.PSIsContainer){Get-ChildItem -LiteralPath $inputItem.FullName -Recurse -File -Force}else{@($inputItem)}
    foreach($file in $files){
      $relative=$file.FullName.Substring($projectPrefix.Length).Replace('\','/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$file.FullName,$relative,[System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
  }
} finally {$archive.Dispose()}
Get-ChildItem -LiteralPath $backupRoot -Filter '*.zip' -File | Where-Object {$_.BaseName -match '^\d+_'} | Sort-Object {[int]($_.BaseName.Split('_')[0])} -Descending | Select-Object -Skip 5 | ForEach-Object {if($_.DirectoryName -eq $backupRoot){Remove-Item -LiteralPath $_.FullName}}
Write-Output ('Backup: '+$target)
`;
execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{stdio:'inherit',env:{...process.env,MTK_BUILD_PROJECT:projectRoot}});
