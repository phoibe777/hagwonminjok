param([switch]$Deploy)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$outputName = if ($Deploy) { '.deploy' } else { '.preview' }
$output = Join-Path $root $outputName

Push-Location -LiteralPath $root
try {
    $appsScriptConfig = if ($Deploy) { 'js/config.js' } else { 'js/config.example.js' }
    foreach ($config in @($appsScriptConfig, 'js/supabase-config.js')) {
        if (!(Test-Path -LiteralPath $config -PathType Leaf)) {
            throw "Required local file is missing: $config"
        }
    }
    New-Item -ItemType Directory -Path (Join-Path $output 'js') -Force | Out-Null
    $pages = 'index.html', 'academy.html', 'operator.html', 'member.html', 'admin.html', 'reset-password.html', 'receipt-frame.html', 'css', 'img'
    Copy-Item -LiteralPath $pages -Destination $output -Recurse -Force
    $scripts = 'academy-api.js','academy-media.js','admin.js','catalog.js','dongne.js','member-api.js','member.js',
        'operator.js','receipt-frame.js','regions.js','reset-password.js','reviews.js','schedules.js','supabase-config.js'
    $source = $scripts | ForEach-Object { Join-Path 'js' $_ }
    Copy-Item -LiteralPath $source -Destination (Join-Path $output 'js') -Force
    Copy-Item -LiteralPath $appsScriptConfig -Destination (Join-Path $output 'js/config.js') -Force
    Write-Output $output
} finally {
    Pop-Location
}
