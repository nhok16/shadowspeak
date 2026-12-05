# ShadowSpeak — Script khởi chạy một lệnh trên Windows (PowerShell)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "==> Khởi chạy ShadowSpeak..." -ForegroundColor Cyan

# 1. Cài đặt Backend (.venv bằng uv hoặc python)
$BackendDir = Join-Path $Root "backend"
$VenvPy = Join-Path $BackendDir ".venv\Scripts\python.exe"
if (-not (Test-Path $VenvPy)) {
    Write-Host "==> Tạo Python virtual environment và cài dependencies..." -ForegroundColor Yellow
    Set-Location $BackendDir
    if (Get-Command uv -ErrorAction SilentlyContinue) {
        uv venv --python 3.12 .venv
        uv pip install --python .venv\Scripts\python.exe -r requirements.txt
        uv pip install --python .venv\Scripts\python.exe https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl
    } else {
        python -m venv .venv
        & $VenvPy -m pip install -r requirements.txt
        & $VenvPy -m spacy download en_core_web_sm
    }
}

# 2. Cài đặt Frontend
$FrontendDir = Join-Path $Root "frontend"
if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
    Write-Host "==> Cài đặt npm packages cho Frontend..." -ForegroundColor Yellow
    Set-Location $FrontendDir
    npm.cmd install
}

# 3. Chạy Backend và Frontend song song
Write-Host "==> Khởi động Backend tại http://127.0.0.1:8000" -ForegroundColor Green
$BackendProc = Start-Process -FilePath (Join-Path $BackendDir ".venv\Scripts\uvicorn.exe") `
    -ArgumentList "app.main:app", "--host", "127.0.0.1", "--port", "8000", "--reload" `
    -WorkingDirectory $BackendDir -PassThru

Write-Host "==> Khởi động Frontend tại http://127.0.0.1:5173" -ForegroundColor Green
Write-Host "==> Nhấn Ctrl+C để dừng ứng dụng." -ForegroundColor Cyan

try {
    Set-Location $FrontendDir
    npm.cmd run dev -- --host 127.0.0.1 --port 5173
} finally {
    if ($BackendProc -and -not $BackendProc.HasExited) {
        Stop-Process -Id $BackendProc.Id -Force
    }
}
