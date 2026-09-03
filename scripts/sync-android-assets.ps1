$root = Split-Path $PSScriptRoot -Parent
$assets = Join-Path $root "android\app\src\main\assets"
if (Test-Path $assets) {
  Remove-Item $assets -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $assets | Out-Null
Copy-Item (Join-Path $root "index.html") $assets -Force
Copy-Item (Join-Path $root "sw.js") $assets -Force
Copy-Item (Join-Path $root "manifest.webmanifest") $assets -Force
Copy-Item (Join-Path $root "css") (Join-Path $assets "css") -Recurse -Force
Copy-Item (Join-Path $root "js") (Join-Path $assets "js") -Recurse -Force
Copy-Item (Join-Path $root "icons") (Join-Path $assets "icons") -Recurse -Force
Copy-Item (Join-Path $root "fonts") (Join-Path $assets "fonts") -Recurse -Force
Write-Output "Android assets updated"
