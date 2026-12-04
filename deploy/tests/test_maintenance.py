"""Exercise the real production nginx rules without changing the running site."""

from contextlib import contextmanager
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import tempfile
import threading
import time
import unittest
from unittest.mock import patch


REPO = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("maintenance", REPO / "deploy/scripts/maintenance.py")
maintenance = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(maintenance)


def flags(body):
    status = json.loads(body)
    return {key: status[key] for key in ("enabled", "restricted")}


class ControlTests(unittest.TestCase):
    def invoke(self, *arguments):
        with patch("sys.argv", ["maintenance", *arguments]), patch("os.geteuid", return_value=0), patch.object(maintenance, "run"):
            return maintenance.main()

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        state_dir = Path(self.temporary.name)
        self.path = state_dir / "state.conf"
        for attribute, value in (("STATE_DIR", state_dir), ("CONFIG_PATH", self.path)):
            patcher = patch.object(maintenance, attribute, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        maintenance.atomic_write(self.path, maintenance.render_config(maintenance.initial_state()))

    def test_rejects_config_injection_and_network_ranges(self):
        for value in ("1.2.3.4; default 1;", "0.0.0.0/0", "example.com", "", "::/0", "fe80::1%eth0", "fe80::1%x; default 1;"):
            with self.subTest(value=value), self.assertRaises(Exception):
                maintenance.render_config({"enabled": True, "allowed_ips": [value]})
        config = maintenance.render_config({"enabled": True, "allowed_ips": ["2001:db8::1", "192.0.2.1"]})
        self.assertIn("2001:db8::1 1;", config)
        self.assertIn("geo $remote_addr", config)
        self.assertNotIn("forwarded", config)

    def test_install_preserves_existing_mode(self):
        state = {"enabled": True, "allowed_ips": ["192.0.2.1"], "updated_at": "test", "expires_at": 2000000000}
        maintenance.atomic_write(self.path, maintenance.render_config(state))
        with patch("sys.argv", ["maintenance", "install"]), patch("os.geteuid", return_value=0):
            maintenance.main()
        self.assertEqual(maintenance.read_state(), state)

    def test_failed_nginx_test_restores_previous_state(self):
        previous = self.path.read_text()
        with patch.object(maintenance, "run", side_effect=[subprocess.CalledProcessError(1, "nginx"), None, None]):
            with self.assertRaisesRegex(RuntimeError, "Przywrócono poprzedni stan"):
                maintenance.update_state({"enabled": True, "allowed_ips": ["192.0.2.1"]})
        self.assertEqual(self.path.read_text(), previous)

    def test_failed_reload_restores_previous_state(self):
        previous = self.path.read_text()
        with patch.object(maintenance, "run", side_effect=[None, subprocess.CalledProcessError(1, "reload"), None, None]):
            with self.assertRaises(RuntimeError):
                maintenance.update_state({"enabled": True, "allowed_ips": ["192.0.2.1"]})
        self.assertEqual(self.path.read_text(), previous)

    def test_cli_changes_and_last_address_protection(self):
        def invoke(*arguments):
            with patch("sys.argv", ["maintenance", *arguments]), patch("os.geteuid", return_value=0), patch.object(maintenance, "run"):
                return maintenance.main()

        invoke("on", "--minutes", "60", "--allow", "192.0.2.1")
        self.assertTrue(maintenance.read_state()["enabled"])
        invoke("allow-add", "2001:db8::1")
        invoke("allow-remove", "192.0.2.1")
        with self.assertRaisesRegex(RuntimeError, "ostatniego IP"):
            invoke("allow-remove", "2001:db8::1")
        self.assertEqual(maintenance.read_state()["allowed_ips"], ["2001:db8::1"])
        invoke("off")
        self.assertFalse(maintenance.read_state()["enabled"])
        self.assertEqual(maintenance.read_state()["allowed_ips"], ["2001:db8::1"])

    def test_ssh_address_is_resolved_before_sudo(self):
        with patch("sys.argv", ["maintenance", "on", "--minutes", "30", "--ssh"]), patch.dict("os.environ", {"SSH_CONNECTION": "2001:db8::5 12345 2001:db8::9 22"}), patch("os.geteuid", return_value=1000), patch("subprocess.call", return_value=0) as sudo:
            maintenance.main()
        self.assertEqual(sudo.call_args.args[0][-5:], ["on", "--minutes", "30", "--allow", "2001:db8::5"])

    def test_minutes_are_required_validated_and_cannot_change_state_on_error(self):
        original = self.path.read_text()
        for arguments in (("on", "--no-allow"), ("on", "--minutes", "0", "--no-allow"),
                          ("on", "--minutes", "-5", "--no-allow"), ("on", "--minutes", "1.5", "--no-allow"),
                          ("on", "--minutes", "99999999", "--no-allow"),
                          ("on", "--minutes", "60", "--no-allow", "--allow", "192.0.2.1")):
            with self.subTest(arguments=arguments), self.assertRaises(SystemExit):
                self.invoke(*arguments)
        self.assertEqual(self.path.read_text(), original)

    def test_deadline_automatically_ends_work_without_browser(self):
        with patch.object(maintenance.time, "time", return_value=1000):
            self.invoke("on", "--minutes", "1", "--no-allow")
        state = maintenance.read_state()
        self.assertEqual(state["allowed_ips"], [])
        self.assertEqual(state["expires_at"], 1060)
        with patch.object(maintenance, "run") as commands:
            self.assertFalse(maintenance.expire_due(now=1059))
            commands.assert_not_called()
            self.assertTrue(maintenance.expire_due(now=1060))
            self.assertFalse(maintenance.expire_due(now=1061))
        self.assertFalse(maintenance.read_state()["enabled"])
        self.assertIsNone(maintenance.read_state()["expires_at"])

    def test_old_deadline_cannot_end_new_work_or_override_manual_off(self):
        with patch.object(maintenance.time, "time", return_value=1000):
            self.invoke("on", "--minutes", "1", "--allow", "192.0.2.1")
        with patch.object(maintenance.time, "time", return_value=1030):
            self.invoke("on", "--minutes", "5", "--allow", "192.0.2.1")
        self.invoke("allow-add", "192.0.2.2")
        self.invoke("allow-remove", "192.0.2.1")
        self.assertEqual(maintenance.read_state()["expires_at"], 1330)
        self.assertFalse(maintenance.expire_due(now=1060))
        self.invoke("off")
        with patch.object(maintenance, "run") as commands:
            self.assertFalse(maintenance.expire_due(now=1331))
            commands.assert_not_called()

    def test_install_migrates_legacy_active_state_to_one_hour(self):
        maintenance.atomic_write(self.path, maintenance.render_config({"enabled": True, "allowed_ips": [], "updated_at": None}))
        with patch.object(maintenance.time, "time", return_value=1000):
            self.invoke("install")
        self.assertEqual(maintenance.read_state()["expires_at"], 4600)
        self.invoke("install")
        self.assertEqual(maintenance.read_state()["expires_at"], 4600)

    def test_cannot_enable_without_automatic_expiry_service(self):
        original = self.path.read_text()
        with patch("sys.argv", ["maintenance", "on", "--minutes", "60", "--no-allow"]), patch("os.geteuid", return_value=0), patch.object(maintenance, "run", side_effect=subprocess.CalledProcessError(3, "systemctl")):
            with self.assertRaisesRegex(RuntimeError, "Usługa automatycznego"):
                maintenance.main()
        self.assertEqual(self.path.read_text(), original)

    def test_overdue_state_after_reboot_expires_and_reload_failure_can_retry(self):
        state = {"enabled": True, "allowed_ips": [], "updated_at": None, "expires_at": 1}
        maintenance.atomic_write(self.path, maintenance.render_config(state))
        with patch.object(maintenance, "run", side_effect=[subprocess.CalledProcessError(1, "nginx"), None, None]):
            with self.assertRaises(RuntimeError):
                maintenance.expire_due(now=1000)
        self.assertTrue(maintenance.read_state()["enabled"])
        with patch.object(maintenance, "run"):
            self.assertTrue(maintenance.expire_due(now=1000))


class Upstream(BaseHTTPRequestHandler):
    def do_GET(self):
        self.reply()

    def do_POST(self):
        self.reply()

    def do_HEAD(self):
        self.reply()

    def reply(self):
        body = json.dumps({"upstream": True, "method": self.command, "path": self.path}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def log_message(self, *args):
        pass


@unittest.skipUnless(shutil.which("nginx"), "nginx is required for integration checks")
class NginxTests(unittest.TestCase):
    @contextmanager
    def site(self, enabled=True, allowed_ips=None):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            state = {"enabled": enabled, "allowed_ips": allowed_ips or [], "updated_at": None}
            (directory / "state.conf").write_text(maintenance.render_config(state))
            maps = (REPO / "deploy/nginx/maintenance-http.conf").read_text().replace(str(maintenance.CONFIG_PATH), str(directory / "state.conf"))
            rules = (REPO / "deploy/nginx/maintenance-server.conf").read_text().replace("/var/lib/shooting-system/maintenance/public", str(REPO / "deploy/maintenance"))
            # Exercise all actual production locations, including the Codex endpoint.
            production = (REPO / "deploy/nginx/shooting-system.conf").read_text()
            logging = production.split("\nserver {", 1)[0].replace("include /etc/nginx/snippets/shooting-maintenance-http.conf;", "")
            server = "server {" + production.rsplit("\nserver {", 1)[1]
            server = "\n".join(line for line in server.splitlines() if not any(value in line for value in ("ssl_certificate", "ssl_dhparam", "include /etc/letsencrypt/")))
            with socket.socket() as reserve:
                reserve.bind(("127.0.0.1", 0))
                port = reserve.getsockname()[1]
            upstream = ThreadingHTTPServer(("127.0.0.1", 0), Upstream)
            worker = threading.Thread(target=upstream.serve_forever, daemon=True)
            worker.start()
            server = server.replace("listen 443 ssl;", f"listen 127.0.0.1:{port};")
            server = server.replace("include /etc/nginx/snippets/shooting-maintenance-server.conf;", rules)
            for upstream_port in (8000, 3000):
                server = server.replace(f"127.0.0.1:{upstream_port}", f"127.0.0.1:{upstream.server_port}")
            server = server.replace("/var/log/nginx/access.log", str(directory / "access.log")).replace("/var/log/nginx/shooting-bots.log", str(directory / "bots.log"))
            config = directory / "nginx.conf"
            config.write_text(f"pid {directory}/nginx.pid; error_log {directory}/error.log; events {{}} http {{ access_log off; {maps} {logging} {server} }}")
            process = subprocess.Popen([shutil.which("nginx"), "-p", temporary, "-c", str(config), "-g", "daemon off;"], stdout=subprocess.PIPE, stderr=subprocess.PIPE)

            def request(path, method="GET", source="127.0.0.2", headers=None):
                connection = http.client.HTTPConnection("127.0.0.1", port, timeout=3, source_address=(source, 0))
                try:
                    connection.request(method, path, headers=headers or {})
                    response = connection.getresponse()
                    return response.status, dict(response.getheaders()), response.read()
                finally:
                    connection.close()

            try:
                for attempt in range(100):
                    if process.poll() is not None:
                        self.fail(process.communicate()[1].decode())
                    try:
                        request("/maintenance/status")
                        break
                    except ConnectionRefusedError:
                        time.sleep(0.02)
                else:
                    self.fail("nginx did not become ready")

                def run_control(command):
                    if "-t" in command:
                        subprocess.run([shutil.which("nginx"), "-p", temporary, "-c", str(config), "-t"], check=True, capture_output=True)
                    else:
                        process.send_signal(signal.SIGHUP)

                def wait_for_state(state):
                    applied_since = None
                    for attempt in range(100):
                        current = flags(request("/maintenance/status")[2])
                        expected = int(state["enabled"] and "127.0.0.2" not in state["allowed_ips"])
                        if current == {"enabled": int(state["enabled"]), "restricted": expected}:
                            if applied_since is None:
                                applied_since = time.monotonic()
                            # Old workers drain briefly during a graceful reload.
                            if time.monotonic() - applied_since >= 0.25:
                                break
                        else:
                            applied_since = None
                        time.sleep(0.02)
                    else:
                        self.fail("nginx did not apply maintenance state")

                def configure(state):
                    with patch.object(maintenance, "CONFIG_PATH", directory / "state.conf"), patch.object(maintenance, "run", side_effect=run_control):
                        maintenance.update_state(state)
                    wait_for_state(state)

                def expire(now):
                    with patch.object(maintenance, "STATE_DIR", directory), patch.object(maintenance, "CONFIG_PATH", directory / "state.conf"), patch.object(maintenance, "run", side_effect=run_control):
                        expired = maintenance.expire_due(now=now)
                        state = maintenance.read_state()
                    wait_for_state(state)
                    return expired

                request.log_path = directory / "bots.log"
                request.configure = configure
                request.expire = expire
                yield request
            finally:
                process.terminate()
                process.communicate(timeout=5)
                upstream.shutdown()
                upstream.server_close()
                worker.join(timeout=5)

    def test_json_log_preserves_host_original_path_and_maintenance_after_redirect(self):
        with self.site() as request:
            code, _, _ = request("/robots.txt?token=TOPSECRET", headers={
                "Host": "www.system-strzelecki.pl",
                "User-Agent": 'Googlebot/2.1 ShootingBotAuditTest/1.0 "quoted"',
                "X-Forwarded-For": "66.249.66.1",
            })
            self.assertEqual(code, 503)
            request("/maintenance/status")
            # Logging happens after the response is sent; wait for the last line.
            for _ in range(100):
                rows = [json.loads(line) for line in request.log_path.read_text().splitlines()]
                if any(row["path"] == "/robots.txt" for row in rows):
                    break
                time.sleep(0.01)
            row = next(row for row in rows if row["path"] == "/robots.txt")
            self.assertEqual(row["host"], "www.system-strzelecki.pl")
            self.assertEqual(row["http_host"], "www.system-strzelecki.pl")
            self.assertEqual(row["ip"], "127.0.0.2")
            self.assertEqual(row["status"], 503)
            self.assertEqual(row["maintenance_blocked"], "1")
            self.assertNotIn("TOPSECRET", request.log_path.read_text())
            self.assertIn('"quoted"', row["ua"])

    def test_blocks_all_app_and_api_routes_including_writes(self):
        with self.site() as request:
            for path in ("/", "/login", "/profile", "/docs", "/openapi.json", "/_next/static/app.js", "/api/health", "/api/me", "/admin/codex-command"):
                for method in ("GET", "POST", "HEAD"):
                    with self.subTest(path=path, method=method):
                        code, headers, body = request(path, method)
                        self.assertEqual(code, 503)
                        self.assertEqual(headers["Cache-Control"], "no-store")
                        self.assertEqual(headers["Retry-After"], "60")
                        self.assertEqual(headers["X-Maintenance-Mode"], "1")
                        if method != "HEAD":
                            if path.startswith("/api/"):
                                self.assertTrue(json.loads(body)["maintenance"])
                            else:
                                self.assertIn("Trwają prace serwisowe".encode(), body)

    def test_allowed_ip_and_local_health_checks_keep_access(self):
        with self.site(allowed_ips=["127.0.0.3"]) as request:
            for source in ("127.0.0.1", "127.0.0.3"):
                for path in ("/", "/api/health", "/admin/codex-command"):
                    with self.subTest(source=source, path=path):
                        code, _, body = request(path, source=source)
                        self.assertEqual(code, 200)
                        self.assertTrue(json.loads(body)["upstream"])
                self.assertEqual(flags(request("/maintenance/status", source=source)[2]), {"enabled": 1, "restricted": 0})
            self.assertEqual(request("/")[0], 503)

    def test_forwarded_headers_do_not_bypass_ip_restriction(self):
        with self.site(allowed_ips=["192.0.2.1"]) as request:
            code, _, _ = request("/api/me", headers={"X-Forwarded-For": "192.0.2.1", "X-Real-IP": "127.0.0.1", "Forwarded": "for=192.0.2.1"})
            self.assertEqual(code, 503)

    def test_only_production_autopay_post_is_exempt(self):
        with self.site() as request:
            path = "/api/premium/autopay/production/itn"
            code, _, body = request(path, "POST")
            self.assertEqual(code, 200)
            self.assertEqual(json.loads(body)["method"], "POST")
            self.assertEqual(json.loads(body)["path"], path.removeprefix("/api"))
            self.assertEqual(request(path)[0], 503)
            for removed in ("/api/premium/autopay/itn", "/api/premium/autopay/sandbox/itn", path + "/extra", "/api/premium/autopay/fake/itn"):
                self.assertEqual(request(removed, "POST")[0], 503)

    def test_recovery_assets_work_without_upstreams_and_do_not_leak_ips(self):
        with self.site(allowed_ips=["192.0.2.1"]) as request:
            code, headers, body = request("/maintenance/status?fresh=1")
            self.assertEqual(code, 200)
            self.assertEqual(flags(body), {"enabled": 1, "restricted": 1})
            self.assertIsInstance(json.loads(body)["server_time"], (int, float))
            self.assertEqual(json.loads(body)["expires_at"], 0)
            self.assertEqual(headers["Cache-Control"], "no-store")
            self.assertNotIn(b"192.0.2.1", body)
            self.assertEqual(request("/maintenance/recovery.js")[0], 200)
            self.assertEqual(request("/maintenance/status", "POST")[0], 503)
            self.assertEqual(request("/maintenance/recovery.js", "POST")[0], 503)
            self.assertEqual(request("/maintenance/page.html")[0], 404)
            # An error-page internal redirect must not exempt any later API request.
            self.assertEqual(request("/api/me")[0], 503)

    def test_off_restores_public_access(self):
        with self.site(enabled=False) as request:
            for path in ("/", "/api/health", "/admin/codex-command"):
                self.assertEqual(request(path)[0], 200)
            self.assertEqual(flags(request("/maintenance/status")[2]), {"enabled": 0, "restricted": 0})

    def test_public_countdown_uses_shared_deadline_and_current_server_time(self):
        with self.site() as request:
            deadline = int(time.time()) + 3600
            request.configure({"enabled": True, "allowed_ips": ["127.0.0.3"], "expires_at": deadline})
            for source in ("127.0.0.2", "127.0.0.3"):
                status = json.loads(request("/maintenance/status", source=source)[2])
                self.assertEqual(status["expires_at"], deadline)
                self.assertAlmostEqual(status["server_time"], time.time(), delta=2)
            request.configure({"enabled": False, "allowed_ips": [], "expires_at": None})
            self.assertEqual(json.loads(request("/maintenance/status")[2])["expires_at"], 0)

    def test_expiry_restores_public_api_through_real_nginx(self):
        with self.site() as request:
            deadline = int(time.time()) + 60
            request.configure({"enabled": True, "allowed_ips": [], "expires_at": deadline})
            self.assertEqual(request("/api/health")[0], 503)
            self.assertFalse(request.expire(deadline - 1))
            self.assertEqual(request("/api/health")[0], 503)
            self.assertTrue(request.expire(deadline))
            self.assertEqual(request("/api/health")[0], 200)
            self.assertEqual(request("/")[0], 200)

    def test_news_images_are_allowed_without_relaxing_script_policy(self):
        with self.site(enabled=False) as request:
            code, headers, _ = request("/")
            self.assertEqual(code, 200)
            directives = dict(part.strip().split(" ", 1) for part in headers["Content-Security-Policy"].split(";") if " " in part.strip())
            self.assertIn("https://*.fbcdn.net", directives["img-src"].split())
            self.assertIn("https://*.cdninstagram.com", directives["img-src"].split())
            self.assertNotIn("https://*.fbcdn.net", directives["script-src"].split())
            self.assertNotIn("https://*.cdninstagram.com", directives["script-src"].split())

    def test_atomic_state_changes_and_real_nginx_reloads(self):
        with self.site(enabled=False) as request:
            self.assertEqual(request("/")[0], 200)
            request.configure({"enabled": True, "allowed_ips": ["127.0.0.3"]})
            self.assertEqual(request("/")[0], 503)
            self.assertEqual(request("/", source="127.0.0.3")[0], 200)
            request.configure({"enabled": True, "allowed_ips": ["127.0.0.2", "127.0.0.3"]})
            self.assertEqual(request("/")[0], 200)
            request.configure({"enabled": True, "allowed_ips": ["127.0.0.3"]})
            self.assertEqual(request("/api/health")[0], 503)
            request.configure({"enabled": False, "allowed_ips": ["127.0.0.3"]})
            self.assertEqual(request("/api/health")[0], 200)


if __name__ == "__main__":
    unittest.main()
