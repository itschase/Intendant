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
$pending=$type.GetMethod('TryClaimPending',[Reflection.BindingFlags]'NonPublic,Static')
$stageUpdate=$type.GetMethod('SavePending',[Reflection.BindingFlags]'NonPublic,Static')
$releaseType=$type.Assembly.GetType('GatewayUpdates+Release',$true)
$release=[Activator]::CreateInstance($releaseType,$true)
$bytes=[IO.File]::ReadAllBytes($package)
$releaseType.GetField('Version',[Reflection.BindingFlags]'NonPublic,Instance').SetValue($release,[Version]::Parse($version))
$releaseType.GetField('Size',[Reflection.BindingFlags]'NonPublic,Instance').SetValue($release,[int]$bytes.Length)
$releaseType.GetField('Digest',[Reflection.BindingFlags]'NonPublic,Instance').SetValue($release,[string]$hash)
foreach($kind in 1,2,3) {
    $id=[Guid]::NewGuid().ToString('N')
    $fixture=Join-Path $stage "transaction-$kind-$id"

    New-Item -ItemType Directory -Path (Join-Path $fixture 'Data'),(Join-Path $fixture 'Credentials'),(Join-Path $fixture 'Runtime') | Out-Null
    $current=Join-Path $fixture 'Intendant Gateway.exe'
    Copy-Item -LiteralPath $baseline -Destination $current

    Set-Content -LiteralPath "$fixture\Data\fixture.txt" -Value 'history stays'
    Set-Content -LiteralPath "$fixture\Credentials\fixture.txt" -Value 'mock only'
    Set-Content -LiteralPath "$fixture\Runtime\fixture.txt" -Value 'legacy runtime stays'
    $stageUpdate.Invoke($null,[object[]]@([string]$fixture,$release,[byte[]]$bytes))
    if([Reflection.AssemblyName]::GetAssemblyName($current).Version.ToString(3) -ne $old) { throw 'Staging changed the installed app' }
    $claim=$pending.Invoke($null,[object[]]@([string]$fixture,[Version]::Parse($old)))
    if($null -eq $claim) { throw 'A verified startup update was not staged' }
    if($null -ne $pending.Invoke($null,[object[]]@([string]$fixture,[Version]::Parse($old)))) { throw 'Startup attempted the same update twice' }
    $work=$claim.GetType().GetField('Work',[Reflection.BindingFlags]'NonPublic,Instance').GetValue($claim)
    $id=Split-Path -Leaf $work
    $exitCode=$apply.Invoke($null,[object[]]@([string]$work,[string[]]@('--apply-staged',$id,$version,$hash),[int]$kind))
    $installed=[Reflection.AssemblyName]::GetAssemblyName($current).Version.ToString(3)
    if($kind -ne 2 -and ($exitCode -ne 0 -or $installed -ne $version -or !(Test-Path -LiteralPath "$fixture\Runtime-$version\Intendant.ico"))) {
        throw "Upgrade fixture failed: $exitCode / $installed"
    }
    if($kind -eq 2 -and ($exitCode -ne 1 -or $installed -ne $old -or (Test-Path -LiteralPath "$fixture\Runtime-$version"))) {
        throw "Rollback fixture failed: $exitCode / $installed"
    }
    $record=Get-Content -LiteralPath "$work\result.log" -Raw
    if($kind -eq 2 -and $record -notmatch "app startup.+previous version restored") { throw "Missing rollback diagnosis" }
    if($kind -ne 2 -and $record -notmatch "complete.+installed") { throw "Missing success record" }
    if((Get-Content -LiteralPath "$fixture\Data\fixture.txt") -ne 'history stays' -or
       (Get-Content -LiteralPath "$fixture\Credentials\fixture.txt") -ne 'mock only' -or
       (Get-Content -LiteralPath "$fixture\Runtime\fixture.txt") -ne 'legacy runtime stays') {
        throw 'Unrelated files were modified'
    }
    "Transaction fixture $kind passed, installed $installed, persistent folders unchanged."
}
