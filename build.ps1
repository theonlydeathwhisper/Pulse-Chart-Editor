$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $version = '1.0.2903.40'
    $cache = Join-Path $PSScriptRoot 'desktop'
    [IO.Directory]::CreateDirectory($cache) | Out-Null
    $package = Join-Path $cache "WebView2.$version.zip"
    if (!(Test-Path -LiteralPath $package)) {
        Invoke-WebRequest -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $package
    }
    if ((Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash -ne 'EF128016DD1E51C59178C827ED5B8AA3322C57AFA8675D930F8109505542AD74') {
        throw 'WebView2 SDK package hash mismatch.'
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $sdk = Join-Path $cache 'sdk'
    [IO.Directory]::CreateDirectory($sdk) | Out-Null
    $zip = [IO.Compression.ZipFile]::OpenRead($package)
    $resources = @()
    try {
        foreach ($entry in 'LICENSE.txt','NOTICE.txt','lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.WinForms.dll','runtimes/win-x64/native/WebView2Loader.dll') {
            $name = Split-Path $entry -Leaf
            $dest = Join-Path $sdk $name
            [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($entry), $dest, $true)
            $resources += "/resource:desktop\sdk\$name,$name"
        }
    } finally { $zip.Dispose() }
    & node .\build.cjs
    if ($LASTEXITCODE -ne 0) {throw 'Failed to bundle the editor.'}
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    $title = 'Pulse 谱面工坊'
    $outFile = Join-Path $PSScriptRoot "dist\$title.exe"
    $options = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
        '/win32icon:Pulse.ico','/win32manifest:Pulse.manifest',"/out:$outFile",
        "/resource:dist\$title.html,Pulse.html",
        '/reference:System.dll,System.Core.dll,System.Drawing.dll,System.Windows.Forms.dll,System.Web.Extensions.dll,System.IO.Compression.dll,System.IO.Compression.FileSystem.dll',
        '/reference:desktop\sdk\Microsoft.Web.WebView2.Core.dll,desktop\sdk\Microsoft.Web.WebView2.WinForms.dll')
    & $compiler @options @resources Program.cs
    if ($LASTEXITCODE -ne 0) {throw 'Compilation failed.'}
    Get-Item -LiteralPath $outFile | Select-Object FullName,Length
} finally {Pop-Location}
