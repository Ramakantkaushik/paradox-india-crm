import os
import re
from urllib.error import URLError
from urllib.request import urlopen

from dotenv import load_dotenv

from make_call import make_call

NGROK_TUNNELS_URL = "http://127.0.0.1:4040/api/tunnels"


def clean_phone_number(raw: str) -> str:
    value = raw.strip()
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
            data = response.read().decode("utf-8")
    except (OSError, URLError):
        return None

    match = re.search(r'"public_url":"(https://[^"]+)"', data)
    return match.group(1).replace("\\/", "/") if match else None


def required_setting(name: str, setup_hint: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value or "paste_" in value or value.startswith("+1XXXXXXXX"):
        raise SystemExit(f"Missing {name}. {setup_hint}")
    return value


def choose_mode() -> str:
    print("\nCall mode:")
    print("1. Live call: client answers, then Twilio connects them to your phone")
    print("2. Voice message: Twilio plays a short text-to-speech message")
    choice = input("Choose 1 or 2 [1]: ").strip()
    return "message" if choice == "2" else "bridge"


def main() -> None:
    load_dotenv()

    required_setting("TWILIO_ACCOUNT_SID", "Copy .env.example to .env and fill it in.")
    required_setting("TWILIO_AUTH_TOKEN", "Paste your Twilio Auth Token into .env.")
    required_setting("TWILIO_PHONE_NUMBER", "Add your Twilio number to .env.")

    if not os.environ.get("PUBLIC_BASE_URL"):
        ngrok_url = get_ngrok_url()
        if ngrok_url:
            os.environ["PUBLIC_BASE_URL"] = ngrok_url
            print(f"Using ngrok URL: {ngrok_url}")
        else:
            raise SystemExit(
                "Could not find ngrok. Start it in another terminal with: ngrok http 5000"
            )

    raw_client_number = input("Client phone number: ")
    client_number = clean_phone_number(raw_client_number)
    mode = choose_mode()

    message = None
    if mode == "message":
        message = input("Message to play: ").strip()
        if not message:
            message = "Hello. This is a quick call from our team. Thank you for your time."
    else:
        required_setting("MY_PHONE_NUMBER", "Add your own verified phone number to .env.")

    call_sid = make_call(to=client_number, mode=mode, message=message)
    print(f"\nCall started successfully: {call_sid}")


if __name__ == "__main__":
    main()
