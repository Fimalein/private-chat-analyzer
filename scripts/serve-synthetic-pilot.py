"""Serve a synthetic-only audited pilot from its extracted artifact directory."""
import argparse
import functools
import http.server
import ipaddress
from pathlib import Path

def main():
    parser = argparse.ArgumentParser(description="Synthetic-only local pilot; never use actual chat logs")
    parser.add_argument("--lan-ip", help="Explicit private LAN IPv4 of this PC; default is loopback only")
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()
    host = "127.0.0.1"
    if args.lan_ip:
        try:
            ip = ipaddress.IPv4Address(args.lan_ip)
        except ValueError:
            parser.error("Use a private LAN IPv4 address.")
        if not any(ip in ipaddress.IPv4Network(net) for net in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")):
            parser.error("Only an explicit RFC1918 private LAN address is allowed.")
        host = str(ip)
    if not 1024 <= args.port <= 65535:
        parser.error("Use an unprivileged port (1024–65535).")
    site = Path(__file__).resolve().parent / "site"
    if not (site / "index.html").is_file():
        parser.error("Extract the complete synthetic-local-pilot artifact first.")
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(site))
    with http.server.ThreadingHTTPServer((host, args.port), handler) as server:
        print(f"SYNTHETIC DATA ONLY: http://{host}:{args.port}/", flush=True)
        print("Use a trusted LAN only; no real chat logs. Ctrl+C to stop.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

if __name__ == "__main__":
    main()
