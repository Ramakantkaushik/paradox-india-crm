# Twilio Voice Call Setup

This folder contains a small Python setup for Twilio Programmable Voice.

## 1. Install dependencies

```powershell
pip install -r requirements.txt
```

## 2. Create your environment file

Copy `.env.example` to `.env`, then fill in:

- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_PHONE_NUMBER`
- `MY_PHONE_NUMBER`

Use E.164 format for phone numbers, such as `+14155550123`.

Your Twilio Account SID and Twilio phone number are already filled into `.env.example`.
For safety, paste the Auth Token yourself into `.env` instead of putting it in code.

## 3. Easiest launch

Double-click:

```text
START_CALL_UI.bat
```

It starts the local web app and opens the calling UI.

Outbound calling works without ngrok or Vercel. A public URL is only needed for
inbound calls, status callbacks, and recording callback logs.

## 4. Start the local voice webhook manually

```powershell
python app.py
```

Keep this terminal open.

## 5. Start ngrok in another terminal

```powershell
ngrok http 5000
```

Copy the HTTPS forwarding URL from ngrok, then add it to `.env`:

```env
PUBLIC_BASE_URL=https://your-ngrok-url.ngrok-free.app
```

## 6. Call a client from the UI

Open:

```text
http://127.0.0.1:5000
```

Enter the client phone number and click **Start Call**.

## 7. Call a client from the terminal

```powershell
python call_client.py
```

The script asks for the client phone number and call mode. If ngrok is running, it
detects the public URL automatically.

## 8. Test a live bridge call manually

This calls the client first, then connects them to `MY_PHONE_NUMBER`.

```powershell
python make_call.py --to +18005550100 --mode bridge
```

## 9. Test a text-to-speech call manually

```powershell
python make_call.py --to +18005550100 --mode message --message "Hello, this is a quick test call."
```

## 10. Configure incoming calls in Twilio

In Twilio Console, open your Twilio number's Voice configuration and set:

- **A call comes in**: Webhook
- **URL**: your ngrok HTTPS URL
- **HTTP method**: POST

When someone calls your Twilio number, `answer_phone.py` will answer and record a short voicemail.

## Important outreach notes

- For a Twilio trial account, you can usually call only verified numbers.
- Your screenshot shows a trial account, so verify your own phone number and any test client numbers first.
- Use one-by-one testing before calling any client list.
- For US outreach, make sure you comply with TCPA, DNC, consent, opt-out, and any industry-specific rules.
- Avoid robocalling, prerecorded sales messages, or high-volume dialing unless you have the right consent and registration in place.
