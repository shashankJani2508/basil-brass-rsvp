# Adds the Gmail and Gemini secrets to Vercel. You type the values into Vercel's own prompts; nobody else sees them.
Set-Location $PSScriptRoot

Write-Host "`n[1/3] Type the Gmail address that will send the invitations, then press Enter:" -ForegroundColor Green
$gmail = Read-Host "Gmail address"
$gmail | vercel env add GMAIL_USER production --force

Write-Host "`n[2/3] Opening Google's App Passwords page. Create one called RSVP and copy the 16 letters." -ForegroundColor Green
Write-Host "      (If Google says it's not available, switch on 2-Step Verification first.)"
Start-Process "https://myaccount.google.com/apppasswords"
$pw = Read-Host "Paste the app password" -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($pw))
($plain -replace '\s', '') | vercel env add GMAIL_APP_PASSWORD production --sensitive --force
$plain = $null

Write-Host "`n[3/3] Opening Google AI Studio. Click 'Create API key' and copy it." -ForegroundColor Green
Start-Process "https://aistudio.google.com/apikey"
$key = Read-Host "Paste the Gemini API key" -AsSecureString
$plainKey = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($key))
$plainKey.Trim() | vercel env add GEMINI_API_KEY production --sensitive --force
$plainKey = $null

Write-Host "`nDeploying with the new settings..." -ForegroundColor Green
vercel deploy --prod --yes | Out-Null
Write-Host "`nAll set. Go back to Claude and say 'done'." -ForegroundColor Green
