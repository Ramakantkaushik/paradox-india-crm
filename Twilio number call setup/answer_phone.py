from app import APP_PORT, app


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=APP_PORT, debug=False)
