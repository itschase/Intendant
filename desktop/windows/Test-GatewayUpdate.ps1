param(
    [Parameter(Mandatory=$true)][string]$CandidateExecutable,
    [Parameter(Mandatory=$true)][string]$BaselineExecutable,
    [Parameter(Mandatory=$true)][string]$Zip,
    [Parameter(Mandatory=$true)][string]$TestDirectory
)
$ErrorActionPreference='Stop'
$candidate=(Resolve-Path -LiteralPath $CandidateExecutable).Path
$baseline=(Resolve-Path -LiteralPath $BaselineExecutable).Path
$package=(Resolve-Path -LiteralPath $Zip).Path
$stage=(Resolve-Path -LiteralPath $TestDirectory).Path
$version=[Reflection.AssemblyName]::GetAssemblyName($candidate).Version.ToString(3)
$old=[Reflection.AssemblyName]::GetAssemblyName($baseline).Version.ToString(3)
$hash=(Get-FileHash -LiteralPath $package).Hash.ToLowerInvariant()
$type=[Reflection.Assembly]::LoadFile($candidate).GetType('GatewayUpdateInstall',$true)
$apply=$type.GetMethod('ApplyCore',[Reflection.BindingFlags]'NonPublic,Static')
foreach($kind in 1,2) {
    $id=[Guid]::NewGuid().ToString('N')
    $fixture=Join-Path $stage "transaction-$kind-$id"
    $work=Join-Path $fixture "Updates\$id"
    New-Item -ItemType Directory -Path $work,(Join-Path $fixture 'Data'),(Join-Path $fixture 'Credentials'),(Join-Path $fixture 'Runtime') | Out-Null
    $current=Join-Path $fixture 'Intendant Gateway.exe'
    Copy-Item -LiteralPath $baseline -Destination $current
    Copy-Item -LiteralPath $package -Destination "$work\verified.zip"
    Set-Content -LiteralPath "$fixture\Data\fixture.txt" -Value 'history stays'
    Set-Content -LiteralPath "$fixture\Credentials\fixture.txt" -Value 'mock only'
    Set-Content -LiteralPath "$fixture\Runtime\fixture.txt" -Value 'legacy runtime stays'
    $exitCode=$apply.Invoke($null,[object[]]@([string]$work,[string[]]@('--apply-staged',$id,$version,$hash),[int]$kind))
    $installed=[Reflection.AssemblyName]::GetAssemblyName($current).Version.ToString(3)
    if($kind -eq 1 -and ($exitCode -ne 0 -or $installed -ne $version -or !(Test-Path -LiteralPath "$fixture\Runtime-$version\Intendant.ico"))) {
        throw "Upgrade fixture failed: $exitCode / $installed"
    }
    if($kind -eq 2 -and ($exitCode -ne 1 -or $installed -ne $old -or (Test-Path -LiteralPath "$fixture\Runtime-$version"))) {
        throw "Rollback fixture failed: $exitCode / $installed"
    }
    if((Get-Content -LiteralPath "$fixture\Data\fixture.txt") -ne 'history stays' -or
       (Get-Content -LiteralPath "$fixture\Credentials\fixture.txt") -ne 'mock only' -or
       (Get-Content -LiteralPath "$fixture\Runtime\fixture.txt") -ne 'legacy runtime stays') {
        throw 'Unrelated files were modified'
    }
    "Transaction fixture $kind passed, installed $installed, persistent folders unchanged."
}

