$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if (Test-Path '.\phaedra.exe') {
    & '.\phaedra.exe' serve
} else {
    & bun run start
}
exit $LASTEXITCODE
