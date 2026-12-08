param([Parameter(Mandatory=$true)][string]$AppDirectory)
$ErrorActionPreference = 'Stop'
$app = (Resolve-Path -LiteralPath $AppDirectory).Path
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
$runtime = Join-Path $app 'Runtime'
$icon = Join-Path $runtime 'Intendant.ico'
$logo = Join-Path $runtime 'Intendant-logo.png'
$gateway = Join-Path $repo 'dist\gateway\intendant-community-gateway.mjs'
$exe = Join-Path $app 'Intendant Gateway.exe'
foreach ($file in @($icon, $logo, $gateway)) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing build input: $file" }
}
if (Get-Process -Name 'Intendant Gateway' -ErrorAction SilentlyContinue | Where-Object Path -eq $exe) {
    throw 'Quit the installed tray app before rebuilding.'
}
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $csc -PathType Leaf)) { throw 'The Windows .NET Framework compiler is not available.' }
& $csc /nologo /warnaserror /optimize+ /target:winexe /platform:x64 /reference:System.dll /reference:System.Core.dll /reference:System.Drawing.dll /reference:System.Windows.Forms.dll /reference:System.Security.dll /reference:System.Net.Http.dll /reference:System.Web.Extensions.dll "/win32icon:$icon" "/out:$exe" (Join-Path $PSScriptRoot 'GatewayTray.cs')
if ($LASTEXITCODE) { throw 'Tray build failed.' }
Copy-Item -LiteralPath $gateway -Destination $runtime -Force
