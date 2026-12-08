# Test fixtures

`test-tls.crt` / `test-tls.key`: a self-signed certificate **for the offline
smoke test only** (`npm run smoke:shield`). It covers the reserved test names
`site-a.test`, `tracker.test`, `site-b.test` and `secure.test`, which the test
maps to 127.0.0.1. The test trusts it inside its own sessions only; it is not
installed anywhere and is worthless outside the test. Regenerate with:

```bash
openssl req -x509 -newkey rsa:2048 -nodes -keyout test-tls.key -out test-tls.crt -days 3650 \
  -subj "/CN=ArtifactDock smoke test (*.test only)" \
  -addext "subjectAltName=DNS:site-a.test,DNS:tracker.test,DNS:site-b.test,DNS:secure.test"
```
