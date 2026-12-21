# Ultimate IPTV website + licentieserver online zetten vanaf deze pc.
# Eerste keer: .\deploy.ps1 -Setup   (maakt geheimen aan en zet de database klaar)
# Daarna:      .\deploy.ps1
param([switch]$Setup)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path node_modules)) { npm install --no-audit --no-fund }
npx wrangler whoami | Out-Host
npx wrangler d1 migrations apply ultimateiptv --remote | Out-Host
npx wrangler deploy 2>&1 | Out-String | Tee-Object -FilePath deploy-last.txt | Out-Host
if ($Setup) {
  $secretFile = Join-Path $PSScriptRoot 'GEHEIM-admin-token.txt'
  if (-not (Test-Path $secretFile)) {
    $rand = { -join ((1..40) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) }) }
    $admin = & $rand; $pepper = & $rand
    $admin | npx wrangler secret put ADMIN_TOKEN | Out-Host
    $pepper | npx wrangler secret put ID_PEPPER | Out-Host
    "ADMIN_TOKEN=$admin`r`nID_PEPPER=$pepper`r`n(Bewaar dit bestand goed. ID_PEPPER nooit veranderen, anders verliezen tv's hun licentie.)" | Set-Content $secretFile
    Write-Host "Geheimen gezet en bewaard in $secretFile"
  }
}
