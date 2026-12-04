# Тестовое пополнение баланса через CryptoCloud: настоящая оплата на маленькую сумму.
# Проверяет весь путь: счёт -> оплата -> уведомление CryptoCloud -> зачисление.
#
# Запуск:  powershell -ExecutionPolicy Bypass -File .\test-topup.ps1
#          powershell -ExecutionPolicy Bypass -File .\test-topup.ps1 -AmountRub 150
#
# Email и пароль вводятся здесь же, никуда не сохраняются и не печатаются.

param(
    [ValidateRange(100, 5000)]
    [int]$AmountRub = 100
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$FinalStatuses = @('paid', 'failed', 'expired', 'cancelled')
$PollSeconds = 5
$WaitMinutes = 30

function Read-DotEnv([string]$Path) {
    $vars = @{}
    foreach ($line in Get-Content -Path $Path -Encoding UTF8) {
        if ($line -match '^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$') {
            $vars[$Matches[1]] = $Matches[2].Trim('"').Trim("'")
        }
    }
    return $vars
}

function Get-ErrorText($Err) {
    if ($Err.ErrorDetails -and $Err.ErrorDetails.Message) { return $Err.ErrorDetails.Message }
    return $Err.Exception.Message
}

function Stop-WithError([string]$Message) {
    Write-Host ""
    Write-Host $Message -ForegroundColor Red
    exit 1
}

# ---------------------------------------------------------------------------

$envFile = Join-Path $PSScriptRoot '.env'
if (-not (Test-Path $envFile)) { Stop-WithError 'Не найден файл .env рядом со скриптом.' }
$cfg = Read-DotEnv $envFile
$url = $cfg['EXPO_PUBLIC_SUPABASE_URL']
$anon = $cfg['EXPO_PUBLIC_SUPABASE_ANON_KEY']
if (-not $url -or -not $anon) { Stop-WithError 'В .env нет EXPO_PUBLIC_SUPABASE_URL или EXPO_PUBLIC_SUPABASE_ANON_KEY.' }
$url = $url.TrimEnd('/')

Write-Host '================================================================' -ForegroundColor Cyan
Write-Host " Unbroken Chain: тестовое пополнение на $AmountRub ₽ (CryptoCloud)" -ForegroundColor Cyan
Write-Host '================================================================' -ForegroundColor Cyan
Write-Host 'Это настоящая оплата: деньги спишутся и придут на баланс в приложении.' -ForegroundColor Yellow
Write-Host ''

Write-Host '1/4 Проверяю связь с Supabase...' -ForegroundColor Gray
try {
    Invoke-RestMethod -Uri "$url/auth/v1/health" -Headers @{ apikey = $anon } -TimeoutSec 15 | Out-Null
} catch {
    Stop-WithError ("Supabase не отвечает: " + (Get-ErrorText $_) + "`nВключите VPN, через который открывается supabase.co, и запустите скрипт снова.")
}

$email = Read-Host 'Email аккаунта в приложении'
$secure = Read-Host 'Пароль (символы не показываются)' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
    $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}
$loginJson = @{ email = $email.Trim(); password = $plain } | ConvertTo-Json -Compress
$plain = $null
try {
    $session = Invoke-RestMethod -Method Post -Uri "$url/auth/v1/token?grant_type=password" `
        -Headers @{ apikey = $anon } -ContentType 'application/json; charset=utf-8' `
        -Body ([System.Text.Encoding]::UTF8.GetBytes($loginJson)) -TimeoutSec 30
} catch {
    Stop-WithError ('Не удалось войти: ' + (Get-ErrorText $_))
} finally {
    $loginJson = $null
}
$auth = @{ apikey = $anon; Authorization = "Bearer $($session.access_token)" }
Write-Host '  Вход выполнен.' -ForegroundColor Green

Write-Host "2/4 Создаю счёт на $AmountRub ₽..." -ForegroundColor Gray
$invoiceJson = @{ amount = $AmountRub; currency = 'RUB'; region = 'ru' } | ConvertTo-Json -Compress
try {
    $invoice = Invoke-RestMethod -Method Post -Uri "$url/functions/v1/create-invoice" -Headers $auth `
        -ContentType 'application/json' -Body $invoiceJson -TimeoutSec 60
} catch {
    Stop-WithError ('Счёт не создался: ' + (Get-ErrorText $_))
}
if (-not ($invoice.pay_url -match '^https://')) { Stop-WithError 'Сервер вернул странную ссылку на оплату, останавливаюсь.' }
Write-Host "  Номер счёта: $($invoice.invoice_id)" -ForegroundColor Green
Write-Host "  Ссылка на оплату: $($invoice.pay_url)" -ForegroundColor Green

Write-Host '3/4 Открываю страницу оплаты в браузере. Оплатите счёт там.' -ForegroundColor Gray
Start-Process $invoice.pay_url

Write-Host "4/4 Жду подтверждения оплаты (до $WaitMinutes минут, Ctrl+C прервёт)..." -ForegroundColor Gray
$deadline = (Get-Date).AddMinutes($WaitMinutes)
$status = ''
$lastShown = ''
while ((Get-Date) -lt $deadline) {
    try {
        $rows = Invoke-RestMethod -Uri "$url/rest/v1/my_invoices?id=eq.$($invoice.invoice_id)&select=status,paid_at" `
            -Headers $auth -TimeoutSec 20
        if ($rows -and @($rows).Count -gt 0) { $status = @($rows)[0].status }
    } catch {
        $status = $lastShown  # временная ошибка сети: просто пробуем снова
    }
    if ($status -and $status -ne $lastShown) {
        Write-Host "  статус счёта: $status" -ForegroundColor White
        $lastShown = $status
    }
    if ($FinalStatuses -contains $status) { break }
    Start-Sleep -Seconds $PollSeconds
}

Write-Host ''
if ($status -eq 'paid') {
    Write-Host 'Готово: оплата подтверждена, баланс пополнен.' -ForegroundColor Green
} else {
    Write-Host "Оплата пока не подтвердилась (статус: $status)." -ForegroundColor Yellow
    Write-Host "Передайте Claude номер счёта $($invoice.invoice_id), он проверит журнал сервера." -ForegroundColor Yellow
}
