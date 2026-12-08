param(
    [Parameter(Mandatory=$true)][string]$AppDirectory,
    [Parameter(Mandatory=$true)][string]$OutputDirectory,
    [ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version='1.0.0'
)
$ErrorActionPreference='Stop'
$app=(Resolve-Path -LiteralPath $AppDirectory).Path
$output=(Resolve-Path -LiteralPath $OutputDirectory).Path
$package=Join-Path $output "Intendant-Gateway-Windows-x64-v$Version.zip"
$sha=$package+'.sha256'
if ((Test-Path -LiteralPath $package) -or (Test-Path -LiteralPath $sha)) { throw 'Release output already exists.' }
$files=[ordered]@{
    'Intendant Gateway.exe' = (Join-Path $app 'Intendant Gateway.exe')
    'Runtime/intendant-community-gateway.mjs' = (Join-Path $app 'Runtime\intendant-community-gateway.mjs')
    'Runtime/Intendant.ico' = (Join-Path $app 'Runtime\Intendant.ico')
    'Runtime/Intendant-logo.png' = (Join-Path $app 'Runtime\Intendant-logo.png')
    'START HERE.txt' = (Join-Path $PSScriptRoot 'START HERE.txt')
}
foreach($file in $files.Values){
    if(!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing release input: $file" }
}
if (([Reflection.AssemblyName]::GetAssemblyName($files['Intendant Gateway.exe'])).Version.ToString(3) -cne $Version) {
    throw 'Package version must match the executable. Build with the same -Version.'
}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$partial=$package+'.partial'
if(Test-Path -LiteralPath $partial){throw 'Partial release output already exists.'}
try {
    $zip=[IO.Compression.ZipFile]::Open($partial,[IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach($entry in $files.GetEnumerator()){
            $item=$zip.CreateEntry($entry.Key,[IO.Compression.CompressionLevel]::Optimal)
            $item.LastWriteTime=[DateTimeOffset]::Parse('2000-01-01T00:00:00Z')
            $inputStream=[IO.File]::OpenRead($entry.Value)
            try {
                $outputStream=$item.Open()
                try {$inputStream.CopyTo($outputStream)} finally {$outputStream.Dispose()}
            } finally {$inputStream.Dispose()}
        }
    } finally { $zip.Dispose() }
    Move-Item -LiteralPath $partial -Destination $package
} finally {
    if(Test-Path -LiteralPath $partial){Remove-Item -LiteralPath $partial}
}
$hash=(Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText($sha, ("{0}  {1}`n" -f $hash,[IO.Path]::GetFileName($package)),[Text.Encoding]::ASCII)
Get-Item -LiteralPath $package,$sha
