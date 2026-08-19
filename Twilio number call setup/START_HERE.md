# Simplest Calling Steps

## One-time setup

1. Copy `.env.example` to `.env`.
2. Paste your Twilio Auth Token into `TWILIO_AUTH_TOKEN`.
3. Put your own verified phone number into `MY_PHONE_NUMBER`.

Your Twilio number is already set as:

```text
+19124201502
```

## Every time you want to call

Double-click:

```text
START_CALL_UI.bat
```

It starts the local call dashboard and opens the UI in your browser.

Outbound calling works without ngrok or Vercel. A public URL is only needed for
inbound calls, status callbacks, and recording callback logs.

## Manual fallback

Open two PowerShell windows in this folder.

### Window 1

```powershell
python answer_phone.py
```

### Window 2

```powershell
python call_client.py
```

Choose option `1` for a live call. Twilio calls the client and then connects them
to your own phone number.

## Recording

The UI has a recording option. When it is enabled, Twilio records the live bridge
call and sends recording details back to this app. Local callback logs are saved
inside `call_logs`.

## Trial account reminder

Your Twilio screenshot shows a trial account. Trial accounts can usually call only
verified phone numbers, so verify test numbers in Twilio before calling.
