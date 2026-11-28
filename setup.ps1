# One-time setup for the live app. Your secrets are typed into Vercel's own prompts; they never appear in code or chat.
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot

Write-Host "`n=== Step 1 of 4: Neon database ===" -ForegroundColor Green
Write-Host "Accept Neon's terms when asked and pick the Free plan. Connect it to project basil-brass-rsvp."
vercel integration add neon

Write-Host "`n=== Step 2 of 4: Gmail address ===" -ForegroundColor Green
Write-Host "Type the Gmail address that will send the invitations (e.g. yourname@gmail.com)."
vercel env add GMAIL_USER production

Write-Host "`n=== Step 3 of 4: Gmail app password ===" -ForegroundColor Green
Write-Host "Opening the App Passwords page. Create one named 'RSVP', copy the 16 letters, paste them below."
Write-Host "(If the page says it's unavailable, turn on 2-Step Verification first.)"
Start-Process "https://myaccount.google.com/apppasswords"
vercel env add GMAIL_APP_PASSWORD production --sensitive

Write-Host "`n=== Step 4 of 4: Gemini API key ===" -ForegroundColor Green
Write-Host "Opening Google AI Studio. Click 'Create API key', copy it, paste it below."
Start-Process "https://aistudio.google.com/apikey"
vercel env add GEMINI_API_KEY production --sensitive

Write-Host "`n=== Deploying with the new settings ===" -ForegroundColor Green
vercel deploy --prod --yes
Write-Host "`nDone. Go back to Claude and say 'done'." -ForegroundColor Green
