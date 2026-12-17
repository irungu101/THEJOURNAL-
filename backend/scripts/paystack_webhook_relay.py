"""Loopback-only relay for Paystack webhook testing.

Accepts only POST /api/v1/payments/webhook/ on 127.0.0.1:8787 and forwards
the exact raw body plus Paystack signature headers to Django on 127.0.0.1:8000.
"""

from __future__ import annotations

import argparse
import http.client
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

WEBHOOK_PATH = "/api/v1/payments/webhook/"
MAX_BODY_BYTES = 1_048_576
DEFAULT_LISTEN_HOST = "127.0.0.1"
DEFAULT_LISTEN_PORT = 8787
DEFAULT_TARGET_HOST = "127.0.0.1"
DEFAULT_TARGET_PORT = 8000
DEFAULT_TARGET_TIMEOUT = 15
LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}


class WebhookRelayServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, server_address, handler, target_host, target_port, target_timeout):
        self.target_host = target_host
        self.target_port = target_port
        self.target_timeout = target_timeout
        super().__init__(server_address, handler)


class WebhookRelayHandler(BaseHTTPRequestHandler):
    server_version = "Task41WebhookRelay/1.0"
    sys_version = ""
    timeout = 15

    def do_POST(self):
        parsed = urlsplit(self.path)
        if parsed.path != WEBHOOK_PATH or parsed.query or parsed.fragment:
            self._send_json(404, {"detail": "Not found."})
            return

        content_length_header = self.headers.get("Content-Length")
        if content_length_header is None:
            self._send_json(411, {"detail": "Content-Length is required."})
            return
        try:
            content_length = int(content_length_header)
        except ValueError:
            self._send_json(400, {"detail": "Invalid Content-Length."})
            return
        if content_length < 0:
            self._send_json(400, {"detail": "Invalid Content-Length."})
            return
        if content_length > MAX_BODY_BYTES:
            # Drain a bounded amount so the client can read the 413 response
            # cleanly. Larger streams are cut off and the connection closes.
            self.rfile.read(MAX_BODY_BYTES + 1)
            self.close_connection = True
            self._send_json(413, {"detail": "Webhook request is too large."})
            return

        raw_body = self.rfile.read(content_length)
        if len(raw_body) != content_length:
            self._send_json(400, {"detail": "Incomplete request body."})
            return

        forwarded_headers = {}
        content_type = self.headers.get("Content-Type")
        if content_type is not None:
            forwarded_headers["Content-Type"] = content_type
        for header_name in ("Paystack-Signature", "X-Paystack-Signature"):
            header_value = self.headers.get(header_name)
            if header_value is not None:
                forwarded_headers[header_name] = header_value

        connection = http.client.HTTPConnection(
            self.server.target_host,
            self.server.target_port,
            timeout=self.server.target_timeout,
        )
        try:
            connection.request(
                "POST",
                WEBHOOK_PATH,
                body=raw_body,
                headers=forwarded_headers,
            )
            response = connection.getresponse()
            response_body = response.read(MAX_BODY_BYTES + 1)
            response_status = response.status
            response_content_type = response.getheader("Content-Type")
        except (OSError, TimeoutError, http.client.HTTPException):
            self._send_json(502, {"detail": "Webhook relay could not reach Django."})
            return
        finally:
            connection.close()

        if len(response_body) > MAX_BODY_BYTES:
            self._send_json(502, {"detail": "Django response was too large."})
            return

        self.send_response(response_status)
        if response_content_type:
            self.send_header("Content-Type", response_content_type)
        else:
            self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(response_body)))
        self.end_headers()
        self.wfile.write(response_body)

    def do_GET(self):
        self._method_not_allowed()

    def do_HEAD(self):
        self._method_not_allowed()

    def do_PUT(self):
        self._method_not_allowed()

    def do_PATCH(self):
        self._method_not_allowed()

    def do_DELETE(self):
        self._method_not_allowed()

    def do_OPTIONS(self):
        self._method_not_allowed()

    def _method_not_allowed(self):
        body = json.dumps({"detail": "Method not allowed."}).encode("utf-8")
        self.send_response(405)
        self.send_header("Allow", "POST")
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        if self.command == "HEAD":
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, status_code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        sys.stderr.write(
            "[webhook-relay] %s %s -> %s\n"
            % (self.command, self.path, format % args)
        )


def parse_args():
    parser = argparse.ArgumentParser(
        description="Loopback-only Paystack webhook relay for Task 41."
    )
    parser.add_argument("--listen-host", default=DEFAULT_LISTEN_HOST)
    parser.add_argument("--listen-port", type=int, default=DEFAULT_LISTEN_PORT)
    parser.add_argument("--target-host", default=DEFAULT_TARGET_HOST)
    parser.add_argument("--target-port", type=int, default=DEFAULT_TARGET_PORT)
    args = parser.parse_args()
    if args.listen_host not in LOOPBACK_HOSTS:
        parser.error("--listen-host must be a loopback address.")
    if args.target_host not in LOOPBACK_HOSTS:
        parser.error("--target-host must be a loopback address.")
    return args


def main():
    args = parse_args()
    server = WebhookRelayServer(
        (args.listen_host, args.listen_port),
        WebhookRelayHandler,
        args.target_host,
        args.target_port,
        DEFAULT_TARGET_TIMEOUT,
    )
    print(
        "Webhook relay listening on "
        f"http://{args.listen_host}:{args.listen_port} -> "
        f"http://{args.target_host}:{args.target_port}{WEBHOOK_PATH} "
        "(POST only)",
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
