"""Local verification for the Task 41 webhook-only relay.

Starts a loopback mock target and the relay on port 8787. It checks exact body
and signature forwarding, method/path rejection and body-size rejection without
touching Django or any database.
"""

from __future__ import annotations

import http.client
import json
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

RELAY_SCRIPT = Path(__file__).with_name("paystack_webhook_relay.py")
RELAY_HOST = "127.0.0.1"
RELAY_PORT = 8787
WEBHOOK_PATH = "/api/v1/payments/webhook/"
TEST_SIGNATURE = "a" * 128
TEST_OTHER_SIGNATURE = "b" * 128


class MockTargetHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length)
        self.server.requests.append(
            {
                "method": self.command,
                "path": self.path,
                "body": body,
                "content_type": self.headers.get("Content-Type"),
                "signature": self.headers.get("Paystack-Signature"),
                "legacy_signature": self.headers.get("X-Paystack-Signature"),
            }
        )
        response = json.dumps({"status": "mock_received"}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        self.wfile.write(response)

    def log_message(self, format, *args):
        return


class MockTargetServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, server_address, handler):
        self.requests = []
        super().__init__(server_address, handler)


def wait_for_port(host, port, timeout=5.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((host, port), timeout=0.2):
                return
        except OSError:
            time.sleep(0.05)
    raise RuntimeError(f"Port {host}:{port} did not open in time.")


def request(method, path, body=None, headers=None):
    connection = http.client.HTTPConnection(RELAY_HOST, RELAY_PORT, timeout=5)
    try:
        connection.request(method, path, body=body, headers=headers or {})
        response = connection.getresponse()
        response_body = response.read()
        return response.status, response_body
    finally:
        connection.close()


def main():
    mock_server = MockTargetServer((RELAY_HOST, 0), MockTargetHandler)
    mock_port = mock_server.server_address[1]
    mock_thread = threading.Thread(target=mock_server.serve_forever, daemon=True)
    mock_thread.start()

    relay_process = subprocess.Popen(
        [
            sys.executable,
            str(RELAY_SCRIPT),
            "--listen-host",
            RELAY_HOST,
            "--listen-port",
            str(RELAY_PORT),
            "--target-host",
            RELAY_HOST,
            "--target-port",
            str(mock_port),
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        wait_for_port(RELAY_HOST, RELAY_PORT)
        raw_body = b'{"event":"charge.success","data":{"reference":"TEST-REF"}}'

        status, body = request(
            "POST",
            WEBHOOK_PATH,
            body=raw_body,
            headers={
                "Content-Type": "application/json",
                "X-Paystack-Signature": TEST_SIGNATURE,
            },
        )
        assert status == 200, (status, body)
        assert len(mock_server.requests) == 1
        forwarded = mock_server.requests[0]
        assert forwarded["method"] == "POST"
        assert forwarded["path"] == WEBHOOK_PATH
        assert forwarded["body"] == raw_body
        assert forwarded["content_type"] == "application/json"
        assert forwarded["legacy_signature"] == TEST_SIGNATURE
        print("RELAY_EXACT_BODY_AND_SIGNATURE=PASS")

        status, body = request(
            "POST",
            WEBHOOK_PATH,
            body=raw_body,
            headers={
                "Content-Type": "application/json",
                "Paystack-Signature": TEST_OTHER_SIGNATURE,
            },
        )
        assert status == 200, (status, body)
        assert mock_server.requests[-1]["signature"] == TEST_OTHER_SIGNATURE
        print("RELAY_OTHER_SIGNATURE_FORWARD=PASS")

        before = len(mock_server.requests)
        status, body = request("GET", WEBHOOK_PATH)
        assert status == 405, (status, body)
        print("RELAY_REJECT_GET=PASS")

        status, body = request(
            "POST",
            "/api/v1/payments/verify/",
            body=b"{}",
            headers={"Content-Type": "application/json"},
        )
        assert status == 404, (status, body)
        print("RELAY_REJECT_OTHER_PATH=PASS")

        status, body = request(
            "POST",
            WEBHOOK_PATH + "?debug=1",
            body=b"{}",
            headers={"Content-Type": "application/json"},
        )
        assert status == 404, (status, body)
        print("RELAY_REJECT_QUERY_STRING=PASS")

        status, body = request(
            "POST",
            WEBHOOK_PATH,
            body=b"x" * 1_048_577,
            headers={"Content-Type": "application/json"},
        )
        assert status == 413, (status, body)
        print("RELAY_REJECT_OVERSIZE_BODY=PASS")

        assert len(mock_server.requests) == before, "Rejected requests reached target."
        print("RELAY_REJECTED_REQUESTS_NOT_FORWARDED=PASS")
        print("ALL_RELAY_VERIFICATIONS=PASS")
    finally:
        relay_process.terminate()
        try:
            relay_process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            relay_process.kill()
            relay_process.wait(timeout=5)
        mock_server.shutdown()
        mock_server.server_close()


if __name__ == "__main__":
    main()
