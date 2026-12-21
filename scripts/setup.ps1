param([switch]$CredentialsOnly)
$ErrorActionPreference = "Stop"
Push-Location (Join-Path $PSScriptRoot "..")
try {
    if (-not (Test-Path -LiteralPath ".env")) {
        $names = "POSTGRES_PASSWORD", "SHOP_DB_PASSWORD", "OPERATOR_DB_PASSWORD",
            "SERVICE_TOKEN", "WEBHOOK_SECRET", "SHOPPER_PASSWORD", "OTHER_PASSWORD", "ADMIN_PASSWORD"
        $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        try {
            $lines = foreach ($name in $names) {
                $bytes = New-Object byte[] 32
                $random.GetBytes($bytes)
                $value = [BitConverter]::ToString($bytes).Replace("-", "").ToLowerInvariant()
                "$name=$value"
            }
            $stream = [System.IO.File]::Open((Join-Path (Get-Location).Path ".env"), [System.IO.FileMode]::CreateNew)
            $writer = [System.IO.StreamWriter]::new($stream)
            try { foreach ($line in $lines) { $writer.WriteLine($line) } }
            finally { $writer.Dispose() }
        }
        finally { $random.Dispose() }
    }
    if (-not $CredentialsOnly) {
        docker compose up --build --wait
        if ($LASTEXITCODE -ne 0) { throw "Docker Compose could not start the demo." }
    }
}
finally { Pop-Location }
