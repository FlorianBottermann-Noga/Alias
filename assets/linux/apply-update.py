#!/usr/bin/python3 -I
"""Installs a new version of Alias, as root.

Part of the Linux package (/usr/lib/slowautomatics-alias/apply-update). Alias
runs as the user and never gets root itself: for an update it starts this
program through pkexec (src/main/linux-update.js), and the desktop asks for
the password (com.slowautomatics.alias.policy beside this file).

Whoever starts it is not trusted. It takes no arguments and no path. What it
needs comes through standard input: the length of the signed manifest (4
bytes, big endian), the manifest, the package. It goes on only if
  - Ed25519 holds under the public key that lies beside this file, and
    ML-DSA-65 too where this computer's OpenSSL knows it (3.5 and later; Alias
    itself has checked both before),
  - the version is newer than the one installed (asked from dpkg),
  - the package has exactly the signed size and SHA-256.
The package is written into a new folder that only root can write to, so
nobody can exchange it between the check and the installation.

If Alias ends meanwhile, an installation that has begun is finished.

Exit code 0: installed. 10: refused, nothing was changed. 11: the package
manager did not install it. 12: it could not be saved. The reason goes to
standard error.
"""
import base64
import fcntl
import glob
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile

PACKAGE = "slowautomatics-alias"  # the name of the package stays (CLAUDE.md)
PRODUCT = "SlowAutomatics Alias"  # as it is signed, src/main/update-trust.js
PREFIX = b"SlowAutomatics Alias update v1\0"
ALGORITHMS = ("ed25519", "ml-dsa-65")
TRUST = os.path.join(os.path.dirname(os.path.realpath(__file__)), "update-trust.json")
WORK = "/var/cache"  # not /run: that is memory, and the package is large
LOCK = "/run/slowautomatics-alias-update.lock"
MAX_MANIFEST = 64 * 1024
MAX_PACKAGE = 1536 * 1024 * 1024
VERSION = re.compile(r"(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})")
# Nothing of the caller's environment reaches the programs started here.
ENVIRONMENT = {
    "PATH": "/usr/sbin:/usr/bin:/sbin:/bin",
    "HOME": "/root",
    "LC_ALL": "C.UTF-8",
    "DEBIAN_FRONTEND": "noninteractive",
}
REFUSED, NOT_INSTALLED, NOT_SAVED = 10, 11, 12


class Refused(Exception):
    pass


def run(*command, **options):
    options.setdefault("stdout", subprocess.DEVNULL)
    return subprocess.run(command, stdin=subprocess.DEVNULL, env=ENVIRONMENT, cwd="/", check=False, **options)


def openssl(*arguments):
    return run("/usr/bin/openssl", *arguments, stderr=subprocess.DEVNULL).returncode == 0


def numbers(version):
    if not isinstance(version, str) or not VERSION.fullmatch(version):
        raise Refused("not a version")
    return tuple(int(n) for n in version.split("."))


def installed():
    done = run("/usr/bin/dpkg-query", "-W", "-f", "${db:Status-Status} ${Version}", PACKAGE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    status, _, version = done.stdout.decode("ascii", "replace").partition(" ")
    if done.returncode != 0 or status != "installed":
        raise Refused("Alias is not installed as a package")
    return version


def put(folder, name, data):
    path = os.path.join(folder, name)
    with open(path, "wb") as f:
        f.write(data)
    return path


def signature_holds(folder, der, message, signature):
    return openssl("pkeyutl", "-verify", "-pubin", "-keyform", "DER", "-inkey", put(folder, "key", der),
                   "-rawin", "-in", put(folder, "message", message), "-sigfile", put(folder, "signature", signature))


def known(folder, der):
    """Can this computer's OpenSSL read the key at all?"""
    return openssl("pkey", "-pubin", "-inform", "DER", "-in", put(folder, "key", der), "-noout")


def open_manifest(raw, trust, folder):
    try:
        envelope = json.loads(raw)
        if envelope["format"] != "alias-update-envelope/1":
            raise Refused("unknown envelope format")
        payload = base64.b64decode(envelope["payload"], validate=True)
        signatures = [(s["alg"], s["key"], base64.b64decode(s["sig"], validate=True)) for s in envelope["signatures"]]
    except (ValueError, KeyError, TypeError) as err:
        raise Refused("broken envelope") from err
    for alg in ALGORITHMS:
        pinned = {}
        for entry in trust["keys"]:
            if entry["alg"] == alg:
                der = base64.b64decode(entry["spki"], validate=True)
                pinned[hashlib.sha256(der).hexdigest()[:16]] = der
        if not pinned:
            raise Refused("no pinned key for " + alg)
        # Whether ML-DSA is skipped depends on this computer alone, never on
        # what the manifest says or leaves out. Ed25519 never is.
        if alg != "ed25519" and not any(known(folder, der) for der in pinned.values()):
            continue
        if not any(a == alg and isinstance(k, str) and k in pinned and signature_holds(folder, pinned[k], PREFIX + payload, sig) for a, k, sig in signatures):
            raise Refused("signature: " + alg)
    try:  # only now is the content worth reading
        return json.loads(payload)
    except ValueError as err:
        raise Refused("broken manifest") from err


def package_of(manifest, current):
    if not isinstance(manifest, dict) or manifest.get("format") != "alias-update/1" or manifest.get("product") != PRODUCT:
        raise Refused("not a manifest of Alias")
    version = manifest.get("version")
    if numbers(version) <= numbers(current):
        raise Refused("not newer than the installed version")
    deb = manifest.get("deb")
    if not isinstance(deb, dict) or deb.get("name") != "%s_%s_amd64.deb" % (PACKAGE, version):
        raise Refused("name of the package")
    if type(deb.get("size")) is not int or not 0 < deb["size"] <= MAX_PACKAGE:
        raise Refused("size of the package")
    if not isinstance(deb.get("sha256"), str) or not re.fullmatch("[0-9a-f]{64}", deb["sha256"]):
        raise Refused("checksum of the package")
    return deb


def read_exactly(source, length):
    data = source.read(length)
    if len(data) != length:
        raise Refused("the input ended early")
    return data


def receive(source, deb, folder):
    """Writes the package while it is hashed; the file is ours alone."""
    path = os.path.join(folder, deb["name"])
    digest = hashlib.sha256()
    left = deb["size"]
    with open(path, "xb") as f:
        while left:
            block = source.read(min(left, 1024 * 1024))
            if not block:
                raise Refused("the input ended early")
            digest.update(block)
            f.write(block)
            left -= len(block)
    if source.read(1) or digest.hexdigest() != deb["sha256"]:
        raise Refused("the package is not the signed one")
    return path


def install(package, folder):
    """apt-get, in a session of its own and writing to a file: it must not
    break off halfway because Alias or the terminal is gone."""
    command = ("/usr/bin/apt-get", "-o", "DPkg::Lock::Timeout=600", "install", "-y", package)
    record = os.path.join(folder, "apt.log")
    with open(record, "wb") as out:
        def done(*arguments):
            return run(*arguments, stdout=out, stderr=subprocess.STDOUT, start_new_session=True).returncode == 0
        # The second try: the lists were too old to fetch something it needs.
        if done(*command) or (done("/usr/bin/apt-get", "update", "-q") and done(*command)):
            return True
    with open(record, encoding="utf-8", errors="replace") as f:
        say("".join(f.readlines()[-15:]))
    return False


def say(text):
    try:
        print(text, file=sys.stderr, flush=True)
    except OSError:  # nobody listens any more
        pass


def main():
    if os.geteuid() != 0:
        say("only root can install")
        return REFUSED
    os.umask(0o022)  # the caller's own could leave our files open to others
    os.chdir("/")
    for number in (signal.SIGHUP, signal.SIGINT, signal.SIGTERM):
        signal.signal(number, lambda *_: None)
    if len(sys.argv) != 1:
        say("takes no arguments")
        return REFUSED
    folder = None
    try:
        with open(LOCK, "w", encoding="ascii") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                say("another update is being installed")
                return NOT_INSTALLED
            for left in glob.glob(os.path.join(WORK, PACKAGE + "-update-*")):
                shutil.rmtree(left, ignore_errors=True)  # of a run that was cut off
            folder = tempfile.mkdtemp(prefix=PACKAGE + "-update-", dir=WORK)
            os.chmod(folder, 0o755)  # apt reads the package as its own user
            with open(TRUST, encoding="utf-8") as f:
                trust = json.load(f)
            source = sys.stdin.buffer
            length = int.from_bytes(read_exactly(source, 4), "big")
            if not 0 < length <= MAX_MANIFEST:
                raise Refused("size of the manifest")
            deb = package_of(open_manifest(read_exactly(source, length), trust, folder), installed())
            return 0 if install(receive(source, deb, folder), folder) else NOT_INSTALLED
    except Refused as err:
        say("refused: %s" % err)
        return REFUSED
    except OSError as err:
        say("not saved: %s" % err.strerror)
        return NOT_SAVED
    finally:
        if folder:
            shutil.rmtree(folder, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
