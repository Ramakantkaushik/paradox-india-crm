import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen

from requests.exceptions import ConnectionError as RequestsConnectionError
from requests.exceptions import Timeout as RequestsTimeout
from dotenv import load_dotenv
from flask import Flask, jsonify, render_template_string, request
from twilio.base.exceptions import TwilioRestException
from twilio.twiml.voice_response import Dial, VoiceResponse

from make_call import make_call

load_dotenv()

APP_PORT = 5000
LOG_DIR = Path("call_logs")
NGROK_TUNNELS_URL = "http://127.0.0.1:4040/api/tunnels"

app = Flask(__name__)

PAGE = """
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Twilio Call Desk</title>
  <style>
    :root {
      color-scheme: light;
      --ink: #101828;
      --muted: #667085;
      --line: #d0d5dd;
      --blue: #0b63f6;
      --blue-dark: #084fc4;
      --green: #047857;
      --red: #b42318;
      --bg: #f5f7fb;
      --panel: #ffffff;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--bg);
      color: var(--ink);
      font-family: Arial, Helvetica, sans-serif;
    }
    main {
      width: min(980px, calc(100% - 32px));
      margin: 0 auto;
      padding: 34px 0;
    }
    .topbar {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 20px;
      margin-bottom: 24px;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 32px;
      line-height: 1.15;
      letter-spacing: 0;
    }
    p { margin: 0; color: var(--muted); line-height: 1.5; }
    .status {
      min-width: 230px;
      padding: 12px 14px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--panel);
      color: var(--muted);
      font-size: 14px;
    }
    .status strong { display: block; color: var(--ink); margin-bottom: 4px; }
    .layout {
      display: grid;
      grid-template-columns: 1.3fr .8fr;
      gap: 18px;
    }
    section {
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 22px;
    }
    label {
      display: block;
      margin-bottom: 8px;
      font-weight: 700;
    }
    input, textarea, select {
      width: 100%;
      border: 1px solid #98a2b3;
      border-radius: 6px;
      padding: 12px 13px;
      font: inherit;
      color: var(--ink);
      background: #fff;
    }
    textarea { min-height: 96px; resize: vertical; }
    .field { margin-bottom: 18px; }
    .row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
    }
    button {
      width: 100%;
      border: 0;
      border-radius: 6px;
      padding: 13px 16px;
      background: var(--blue);
      color: white;
      font-weight: 700;
      font-size: 16px;
      cursor: pointer;
    }
    button:hover { background: var(--blue-dark); }
    button:disabled { opacity: .65; cursor: wait; }
    .note {
      margin-top: 14px;
      color: var(--muted);
      font-size: 14px;
    }
    .result {
      display: none;
      margin-top: 16px;
      padding: 13px;
      border-radius: 6px;
      font-size: 14px;
      line-height: 1.5;
      border: 1px solid var(--line);
      background: #f9fafb;
      overflow-wrap: anywhere;
    }
    .result.ok { display: block; border-color: #a7f3d0; color: var(--green); background: #ecfdf3; }
    .result.err { display: block; border-color: #fecdca; color: var(--red); background: #fef3f2; }
    .facts {
      display: grid;
      gap: 14px;
      margin-top: 18px;
    }
    .fact {
      padding-bottom: 14px;
      border-bottom: 1px solid #eaecf0;
    }
    .fact:last-child { border-bottom: 0; padding-bottom: 0; }
    .fact b { display: block; margin-bottom: 4px; }
    .mode-message { display: none; }
    @media (max-width: 760px) {
      main { width: min(100% - 22px, 980px); padding-top: 18px; }
      .topbar, .layout, .row { display: block; }
      .status { margin-top: 16px; }
      section { margin-bottom: 14px; padding: 16px; }
    }
  </style>
</head>
<body>
  <main>
    <div class="topbar">
      <div>
        <h1>Twilio Call Desk</h1>
        <p>Enter a client number, choose the call type, and start the call.</p>
      </div>
      <div class="status">
        <strong>System status</strong>
        <span id="systemStatus">Checking...</span>
      </div>
    </div>

    <div class="layout">
      <section>
        <form id="callForm">
          <div class="field">
            <label for="to">Client phone number</label>
            <input id="to" name="to" autocomplete="tel" placeholder="+18005550100 or 8005550100" required>
          </div>

          <div class="row">
            <div class="field">
              <label for="mode">Call type</label>
              <select id="mode" name="mode">
                <option value="agent_first">Call me first, then client</option>
                <option value="bridge">Call client first, then me</option>
                <option value="message">Voice message only</option>
              </select>
            </div>
            <div class="field">
              <label for="record">Recording</label>
              <select id="record" name="record">
                <option value="true">Record call</option>
                <option value="false">Do not record</option>
              </select>
            </div>
          </div>

          <div class="field mode-message" id="messageBox">
            <label for="message">Voice message</label>
            <textarea id="message" name="message">Hello. This is a quick call from our team. Thank you for your time.</textarea>
          </div>

          <button id="startButton" type="submit">Start Call</button>
          <div class="note">For trial accounts, Twilio usually allows calls only to verified numbers.</div>
          <div id="result" class="result"></div>
        </form>
      </section>

      <section>
        <h2 style="margin:0 0 8px;font-size:20px;">Current setup</h2>
        <p>These values are loaded from your local `.env` file.</p>
        <div class="facts">
          <div class="fact"><b>Twilio number</b><span id="twilioNumber">...</span></div>
          <div class="fact"><b>Your phone</b><span id="agentNumber">...</span></div>
          <div class="fact"><b>Public URL</b><span id="publicUrl">Optional for outbound calls</span></div>
          <div class="fact"><b>Recent recording</b><span id="recordingStatus">Waiting for callback</span></div>
        </div>
      </section>
    </div>
  </main>

  <script>
    const form = document.getElementById("callForm");
    const result = document.getElementById("result");
    const button = document.getElementById("startButton");
    const mode = document.getElementById("mode");
    const messageBox = document.getElementById("messageBox");

    function showResult(kind, text) {
      result.className = "result " + kind;
      result.textContent = text;
    }

    async function refreshStatus() {
      const response = await fetch("/api/status");
      const data = await response.json();
      document.getElementById("systemStatus").textContent = data.ready ? "Ready to call" : data.message;
      document.getElementById("twilioNumber").textContent = data.twilio_number || "Missing";
      document.getElementById("agentNumber").textContent = data.agent_number || "Missing";
      document.getElementById("publicUrl").textContent = data.public_base_url || data.public_url_note;
      document.getElementById("recordingStatus").textContent = data.latest_recording || "Waiting for callback";
    }

    mode.addEventListener("change", () => {
      messageBox.style.display = mode.value === "message" ? "block" : "none";
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      button.disabled = true;
      showResult("", "");
      const payload = Object.fromEntries(new FormData(form).entries());

      try {
        const response = await fetch("/api/call", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not start call");
        showResult("ok", "Call started. SID: " + data.call_sid);
        await refreshStatus();
      } catch (error) {
        showResult("err", error.message);
      } finally {
        button.disabled = false;
      }
    });

    refreshStatus();
    setInterval(refreshStatus, 8000);
  </script>
</body>
</html>
"""


def clean_phone_number(raw: str) -> str:
    value = (raw or "").strip()
    if value.startswith("+"):
        digits = "+" + re.sub(r"\D", "", value[1:])
    else:
        digits = re.sub(r"\D", "", value)
        if len(digits) == 10:
            digits = "+1" + digits
        elif len(digits) == 11 and digits.startswith("1"):
            digits = "+" + digits
        else:
            digits = "+" + digits

    if not re.fullmatch(r"\+\d{10,15}", digits):
        raise ValueError("Use a valid phone number, for example +18005550100.")
    return digits


def get_ngrok_url() -> str | None:
    try:
        with urlopen(NGROK_TUNNELS_URL, timeout=2) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except (OSError, URLError, json.JSONDecodeError):
        return None

    for tunnel in payload.get("tunnels", []):
        public_url = tunnel.get("public_url", "")
        if public_url.startswith("https://"):
            return public_url
    return None


def public_base_url() -> str | None:
    configured = os.environ.get("PUBLIC_BASE_URL", "").strip()
    if configured:
        return configured.rstrip("/")

    ngrok_url = get_ngrok_url()
    if ngrok_url:
        os.environ["PUBLIC_BASE_URL"] = ngrok_url.rstrip("/")
        return os.environ["PUBLIC_BASE_URL"]
    return None


def missing_settings() -> list[str]:
    missing = []
    for name in ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER", "MY_PHONE_NUMBER"]:
        value = os.environ.get(name, "").strip()
        if not value or "paste_" in value or value.startswith("+1XXXXXXXX"):
            missing.append(name)
    return missing


def log_callback(kind: str, values: dict[str, str]) -> None:
    LOG_DIR.mkdir(exist_ok=True)
    event = {
        "kind": kind,
        "received_at": datetime.now(timezone.utc).isoformat(),
        "values": dict(values),
    }
    with (LOG_DIR / f"{kind}.jsonl").open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(event) + "\n")


def latest_recording_summary() -> str | None:
    path = LOG_DIR / "recording.jsonl"
    if not path.exists():
        return None
    lines = path.read_text(encoding="utf-8").splitlines()
    if not lines:
        return None
    event = json.loads(lines[-1])
    values = event.get("values", {})
    status = values.get("RecordingStatus", "received")
    url = values.get("RecordingUrl", "")
    sid = values.get("RecordingSid", "")
    return f"{status} {sid} {url}".strip()


def friendly_call_error(exc: Exception) -> str:
    text = str(exc)
    if isinstance(exc, RequestsConnectionError) or "Failed to resolve" in text or "NameResolutionError" in text:
        return (
            "Could not reach Twilio API. Check your internet connection, DNS, VPN/proxy, "
            "or firewall, then restart the app and try again."
        )
    if isinstance(exc, RequestsTimeout) or "timed out" in text.lower():
        return "Twilio API request timed out. Check your internet connection and try again."
    if isinstance(exc, TwilioRestException):
        return f"Twilio rejected the call: {exc.msg or text}"
    return text


@app.route("/", methods=["GET"])
def dashboard():
    return render_template_string(PAGE)


@app.route("/api/status", methods=["GET"])
def api_status():
    missing = missing_settings()
    ready = not missing
    message = "Ready to call" if ready else "Missing: " + ", ".join(missing)
    return jsonify(
        {
            "ready": ready,
            "message": message,
            "twilio_number": os.environ.get("TWILIO_PHONE_NUMBER", ""),
            "agent_number": os.environ.get("MY_PHONE_NUMBER", ""),
            "public_base_url": public_base_url(),
            "public_url_note": "Optional for outbound calls. Needed for inbound calls and callbacks.",
            "latest_recording": latest_recording_summary(),
        }
    )


@app.route("/api/call", methods=["POST"])
def api_call():
    data = request.get_json(force=True)
    missing = missing_settings()
    if missing:
        return jsonify({"error": "Missing setup: " + ", ".join(missing)}), 400

    try:
        to_number = clean_phone_number(data.get("to", ""))
        mode = data.get("mode", "bridge")
        record = data.get("record") == "true"
        message = data.get("message", "")
        call_sid = make_call(to=to_number, mode=mode, message=message, record=record)
    except Exception as exc:
        return jsonify({"error": friendly_call_error(exc)}), 400

    return jsonify({"call_sid": call_sid})


@app.route("/voice/inbound", methods=["GET", "POST"])
@app.route("/voice", methods=["GET", "POST"])
def inbound_call():
    response = VoiceResponse()
    callback_url = public_base_url()
    response.say("Hello. Thanks for calling. Please leave a message after the tone.")
    record_args = {"max_length": 60, "play_beep": True}
    if callback_url:
        record_args["recording_status_callback"] = f"{callback_url}/callbacks/recording"
    response.record(**record_args)
    response.say("Thank you. Goodbye.")
    return str(response)


@app.route("/voice/outbound", methods=["GET", "POST"])
def outbound_message():
    response = VoiceResponse()
    message = request.values.get(
        "message",
        "Hello. This is a quick call from our team. Thank you for your time.",
    )
    response.say(message, voice="alice")
    return str(response)


@app.route("/voice/bridge", methods=["GET", "POST"])
def bridge_to_agent():
    response = VoiceResponse()
    agent_number = request.values.get("agent")
    should_record = request.values.get("record") == "true"
    base_url = public_base_url()

    if not agent_number:
        response.say("The call could not be connected because the agent number is missing.")
        return str(response)

    response.say("Please hold while we connect you.", voice="alice")
    dial_args = {"caller_id": request.values.get("caller_id")}
    if should_record:
        dial_args["record"] = "record-from-answer-dual"
    if should_record and base_url:
        dial_args.update(
            {
                "recording_status_callback": f"{base_url}/callbacks/recording",
                "recording_status_callback_method": "POST",
            }
        )
    dial = Dial(**dial_args)
    dial.number(agent_number)
    response.append(dial)
    return str(response)


@app.route("/voice/agent-first", methods=["GET", "POST"])
def agent_first_bridge():
    response = VoiceResponse()
    client_number = request.values.get("client")
    should_record = request.values.get("record") == "true"
    base_url = public_base_url()

    if not client_number:
        response.say("The client number is missing.")
        return str(response)

    response.say("You are connected. Dialing the client now.", voice="alice")
    dial_args = {"caller_id": request.values.get("caller_id")}
    if should_record:
        dial_args["record"] = "record-from-answer-dual"
    if should_record and base_url:
        dial_args.update(
            {
                "recording_status_callback": f"{base_url}/callbacks/recording",
                "recording_status_callback_method": "POST",
            }
        )
    dial = Dial(**dial_args)
    dial.number(client_number)
    response.append(dial)
    return str(response)


@app.route("/callbacks/status", methods=["POST"])
def call_status_callback():
    log_callback("status", request.values)
    return ("", 204)


@app.route("/callbacks/recording", methods=["POST"])
def recording_callback():
    log_callback("recording", request.values)
    return ("", 204)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=APP_PORT, debug=False)
