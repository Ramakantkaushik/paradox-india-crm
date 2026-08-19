import argparse
import os
from urllib.parse import urlencode

from dotenv import load_dotenv
from twilio.rest import Client
from twilio.twiml.voice_response import Dial, VoiceResponse


def required_env(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        raise SystemExit(f"Missing {name}. Add it to .env or set it in PowerShell.")
    return value


def build_url(base_url: str, path: str, params: dict[str, str]) -> str:
    return f"{base_url.rstrip('/')}{path}?{urlencode(params)}"


def optional_public_base_url() -> str:
    return os.environ.get("PUBLIC_BASE_URL", "").strip().rstrip("/")


def build_inline_twiml(
    mode: str,
    twilio_number: str,
    agent_number: str | None,
    client_number: str | None,
    message: str | None,
    record: bool,
) -> str:
    response = VoiceResponse()
    if mode == "bridge":
        if not agent_number:
            raise SystemExit("Missing MY_PHONE_NUMBER. Add it to .env.")
        response.say("Please hold while we connect you.", voice="alice")
        dial_args = {"caller_id": twilio_number}
        if record:
            dial_args["record"] = "record-from-answer-dual"
        dial = Dial(**dial_args)
        dial.number(agent_number)
        response.append(dial)
    elif mode == "agent_first":
        if not client_number:
            raise SystemExit("Missing client number.")
        response.say("You are connected. Dialing the client now.", voice="alice")
        dial_args = {"caller_id": twilio_number}
        if record:
            dial_args["record"] = "record-from-answer-dual"
        dial = Dial(**dial_args)
        dial.number(client_number)
        response.append(dial)
    else:
        response.say(
            message or "Hello. This is a quick call from our team. Thank you for your time.",
            voice="alice",
        )
    return str(response)


def make_call(to: str, mode: str = "bridge", message: str | None = None, record: bool = True) -> str:
    account_sid = required_env("TWILIO_ACCOUNT_SID")
    auth_token = required_env("TWILIO_AUTH_TOKEN")
    twilio_number = required_env("TWILIO_PHONE_NUMBER")
    public_base_url = optional_public_base_url()

    if mode in ["bridge", "agent_first"]:
        agent_number = required_env("MY_PHONE_NUMBER")
        url_params = {"agent": agent_number, "caller_id": twilio_number, "record": str(record).lower()}
    else:
        agent_number = None
        url_params = {"message": message or "Hello. This is a quick call from our team. Thank you for your time."}

    client = Client(account_sid, auth_token)
    first_number = agent_number if mode == "agent_first" else to
    create_args = {"to": first_number, "from_": twilio_number}
    if public_base_url:
        if mode == "bridge":
            path = "/voice/bridge"
        elif mode == "agent_first":
            path = "/voice/agent-first"
            url_params["client"] = to
        else:
            path = "/voice/outbound"
        create_args.update(
            {
                "url": build_url(public_base_url, path, url_params),
                "status_callback": f"{public_base_url}/callbacks/status",
                "status_callback_method": "POST",
                "status_callback_event": ["initiated", "ringing", "answered", "completed"],
            }
        )
    else:
        create_args["twiml"] = build_inline_twiml(
            mode=mode,
            twilio_number=twilio_number,
            agent_number=agent_number,
            client_number=to,
            message=message,
            record=record,
        )

    call = client.calls.create(**create_args)
    return call.sid


def main() -> None:
    load_dotenv()

    parser = argparse.ArgumentParser(description="Make an outbound Twilio Voice call.")
    parser.add_argument("--to", required=True, help="Client number in E.164 format, e.g. +18005550100")
    parser.add_argument(
        "--mode",
        choices=["message", "bridge", "agent_first"],
        default="agent_first",
        help="agent_first calls you first, then dials the client.",
    )
    parser.add_argument(
        "--message",
        default="Hello. This is a quick call from our team. Thank you for your time.",
        help="Text-to-speech message for message mode.",
    )
    args = parser.parse_args()

    call_sid = make_call(to=args.to, mode=args.mode, message=args.message)
    print(f"Call started: {call_sid}")


if __name__ == "__main__":
    main()
