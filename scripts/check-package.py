#!/usr/bin/env python3
"""Checks the Linux package of Alias the way another program should do it.

    python3 scripts/check-package.py --trust update-trust.json \\
        --installed 0.35.3 alias-update.json slowautomatics-alias_0.36.0_amd64.deb

An example to copy from, and the counter-check of a release (release.yml): it
shares no code with Alias. It needs Python and the command openssl, nothing
else, and never uses the network. What it does and why: docs/PAKET-PRUEFEN.md.

--trust is YOUR copy of the public keys, delivered with your program. Never
load it from where the package comes from.

Exit code 0: the package is genuine and newer. 1: refused, with the reason.
"""
import argparse
import base64
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile

PREFIX = b"SlowAutomatics Alias update v1\0"
ALGORITHMS = ("ed25519", "ml-dsa-65")
MAX_MANIFEST = 64 * 1024
VERSION = re.compile(r"(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})")


class Refused(Exception):
    pass


def openssl(*args):
    done = subprocess.run(["openssl", *args], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return done.returncode == 0


def numbers(version):
    if not isinstance(version, str) or not VERSION.fullmatch(version):
        raise Refused("not a version: %r" % (version,))
    return tuple(int(n) for n in version.split("."))


def signature_holds(folder, der, message, signature):
    names = {"key": der, "message": message, "signature": signature}
    for name, data in names.items():
        with open(os.path.join(folder, name), "wb") as f:
            f.write(data)
    key, text, sig = (os.path.join(folder, n) for n in names)
    return openssl("pkeyutl", "-verify", "-pubin", "-keyform", "DER", "-inkey", key, "-rawin", "-in", text, "-sigfile", sig)


def known(folder, der):
    """Can this openssl read the key at all? ML-DSA needs OpenSSL 3.5."""
    path = os.path.join(folder, "key")
    with open(path, "wb") as f:
        f.write(der)
    return openssl("pkey", "-pubin", "-inform", "DER", "-in", path, "-noout")


def open_manifest(raw, trust):
    """Returns the manifest and the algorithms that were checked."""
    if len(raw) > MAX_MANIFEST:
        raise Refused("manifest too large")
    try:
        envelope = json.loads(raw)
        if envelope["format"] != "alias-update-envelope/1":
            raise Refused("unknown envelope format")
        payload = base64.b64decode(envelope["payload"], validate=True)
        signatures = [(s["alg"], s["key"], base64.b64decode(s["sig"], validate=True)) for s in envelope["signatures"]]
    except (ValueError, KeyError, TypeError) as err:
        raise Refused("broken envelope") from err

    checked = []
    with tempfile.TemporaryDirectory() as folder:
        for alg in ALGORITHMS:
            pinned = [base64.b64decode(k["spki"]) for k in trust["keys"] if k["alg"] == alg]
            if not pinned:
                raise Refused("no pinned key for " + alg)
            # Whether an algorithm is skipped depends on this computer alone,
            # never on what the manifest says or leaves out. Ed25519 never is.
            if alg != "ed25519" and not any(known(folder, der) for der in pinned):
                continue
            ids = {hashlib.sha256(der).hexdigest()[:16]: der for der in pinned}
            if not any(a == alg and k in ids and signature_holds(folder, ids[k], PREFIX + payload, sig) for a, k, sig in signatures):
                raise Refused("signature: " + alg)
            checked.append(alg)

    try:  # only now is the content worth reading
        return json.loads(payload), checked
    except ValueError as err:
        raise Refused("broken manifest") from err


def package_of(manifest, installed):
    if not isinstance(manifest, dict) or manifest.get("format") != "alias-update/1" or manifest.get("product") != "SlowAutomatics Alias":
        raise Refused("not a manifest of Alias")
    version = manifest.get("version")
    if numbers(version) <= numbers(installed):
        raise Refused("not newer than %s: %s" % (installed, version))
    deb = manifest.get("deb")
    if not isinstance(deb, dict):
        raise Refused("the manifest names no Linux package")
    if deb.get("name") != "slowautomatics-alias_%s_amd64.deb" % version:
        raise Refused("name of the package")
    if type(deb.get("size")) is not int or deb["size"] < 1:
        raise Refused("size of the package")
    if not isinstance(deb.get("sha256"), str) or not re.fullmatch("[0-9a-f]{64}", deb["sha256"]):
        raise Refused("checksum of the package")
    if not isinstance(deb.get("url"), str) or not re.fullmatch(r"https://\S+", deb["url"]):
        raise Refused("address of the package")
    return deb


def check_file(path, deb):
    digest = hashlib.sha256()
    size = 0
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(block)
            size += len(block)
    if size != deb["size"] or digest.hexdigest() != deb["sha256"]:
        raise Refused("the file is not the signed one")


def main():
    parser = argparse.ArgumentParser(description="Checks the Linux package of Alias against its signed manifest.")
    parser.add_argument("--trust", required=True, help="your own copy of update-trust.json")
    parser.add_argument("--installed", required=True, help="version that is installed now, 0.0.0 if none")
    parser.add_argument("manifest", help="alias-update.json")
    parser.add_argument("package", help="the downloaded .deb")
    args = parser.parse_args()
    try:
        with open(args.trust, encoding="utf-8") as f:
            trust = json.load(f)
        with open(args.manifest, "rb") as f:
            raw = f.read(MAX_MANIFEST + 1)
        manifest, checked = open_manifest(raw, trust)
        check_file(args.package, package_of(manifest, args.installed))
    except (Refused, OSError) as err:
        print("refused: %s" % err, file=sys.stderr)
        return 1
    print("genuine: Alias %s of %s, signatures checked: %s" % (manifest["version"], manifest.get("released"), ", ".join(checked)))
    if len(checked) < len(ALGORITHMS):
        print("not checked: %s, this openssl does not know it" % ", ".join(a for a in ALGORITHMS if a not in checked), file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
