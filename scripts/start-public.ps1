# Dragon&Dongeon — démarrage complet + lien public ngrok (Windows PowerShell).
#   powershell -ExecutionPolicy Bypass -File scripts\start-public.ps1          lance tout et affiche le lien
#   powershell -ExecutionPolicy Bypass -File scripts\start-public.ps1 -Stop    arrête tout
param([switch]$Stop)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

function Say($m) { Write-Host "> $m" -ForegroundColor Cyan }
function Die($m) { Write-Host "x $m" -ForegroundColor Red; exit 1 }

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Die 'Docker est introuvable : installez Docker Desktop.' }
docker info *> $null; if ($LASTEXITCODE -ne 0) { Die 'Docker ne répond pas : démarrez Docker Desktop.' }

if ($Stop) { docker compose --profile public down; Remove-Item public-url.txt -ErrorAction SilentlyContinue; Say 'Arrêté.'; exit 0 }

if (-not (Test-Path .env)) { Copy-Item .env.example .env; Say '.env créé' }
function Get-Env($k) { $l = Get-Content .env | Where-Object { $_ -match "^$k=" } | Select-Object -Last 1; if ($l) { $l.Substring($k.Length + 1) } else { '' } }
function Set-Env($k, $v) { $c = @(Get-Content .env | Where-Object { $_ -notmatch "^$k=" }); $c += "$k=$v"; Set-Content .env $c }
function Rand($n) { -join ((48..57) + (65..90) + (97..122) | Get-Random -Count $n | ForEach-Object { [char]$_ }) }

if (-not (Get-Env 'JWT_SECRET')) { Set-Env 'JWT_SECRET' (Rand 60); Say 'Secret JWT généré' }
$admin = Get-Env 'ADMIN_PASSWORD'
if (-not $admin -or $admin -eq 'admin12345') { Set-Env 'ADMIN_PASSWORD' (Rand 16); Say 'Mot de passe administrateur généré (voir .env)' }

$token = if ($env:NGROK_AUTHTOKEN) { $env:NGROK_AUTHTOKEN } else { Get-Env 'NGROK_AUTHTOKEN' }
if (-not $token) {
  Write-Host 'Jeton ngrok gratuit requis : https://dashboard.ngrok.com/get-started/your-authtoken'
  $token = Read-Host 'Collez votre jeton ngrok'
  if (-not $token) { Die 'Aucun jeton saisi.' }
  Set-Env 'NGROK_AUTHTOKEN' $token
}
$env:NGROK_AUTHTOKEN = $token

Say 'Construction et démarrage des conteneurs…'
docker compose --profile public up -d --build
if ($LASTEXITCODE -ne 0) { Die 'Échec de docker compose.' }

Say 'Attente du serveur de jeu…'
$ok = $false
for ($i = 0; $i -lt 90 -and -not $ok; $i++) {
  try { Invoke-WebRequest -UseBasicParsing http://localhost:8080/health -TimeoutSec 2 | Out-Null; $ok = $true } catch { Start-Sleep 2 }
}
if (-not $ok) { Die 'Le serveur ne répond pas : docker compose logs app1' }

Say 'Ouverture du tunnel ngrok…'
$url = $null
for ($i = 0; $i -lt 60 -and -not $url; $i++) {
  try { $url = (Invoke-RestMethod http://127.0.0.1:4040/api/tunnels).tunnels | Where-Object { $_.public_url -like 'https://*' } | Select-Object -First 1 -ExpandProperty public_url } catch { }
  if (-not $url) { Start-Sleep 2 }
}
if (-not $url) { Die 'Lien ngrok introuvable : docker compose logs ngrok' }
Set-Content public-url.txt $url
try { Set-Clipboard $url } catch { }
Write-Host ''
Write-Host '  Dragon&Dongeon est en ligne !' -ForegroundColor Magenta
Write-Host "  Lien à partager : $url (copié dans le presse-papiers)" -ForegroundColor Red
Write-Host '  En local : http://localhost:8080'
Write-Host '  Arrêter : scripts\start-public.ps1 -Stop'
