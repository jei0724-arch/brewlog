Set-Location (Split-Path $PSScriptRoot -Parent)

if (-not (git status --porcelain)) { exit 0 }

npm run build *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Output "auto-push: 빌드 실패로 push 하지 않았습니다."
  exit 0
}

$files = (git status --porcelain | ForEach-Object { $_.Substring(3) }) -join ', '
if ($files.Length -gt 120) { $files = $files.Substring(0, 120) + '...' }

git add -A
git commit -m "update: $files" *> $null
git push *> $null
if ($LASTEXITCODE -eq 0) { Write-Output "auto-push: 커밋 및 push 완료 ($files)" }
else { Write-Output "auto-push: push 실패 (커밋은 로컬에 남아 있음)" }
exit 0
