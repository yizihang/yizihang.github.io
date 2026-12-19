#!/usr/bin/env python3
"""One-time file transfer helper: downloads a bundled update archive and commits it."""
import io
import os
import subprocess
import sys
import time
import urllib.request
import zipfile

ZIP_URL = "https://aka.doubaocdn.com/s/d7ThmrUhC2"
FILES = [
    "index.html",
    "assets/app.js",
    "scripts/aggregate.py",
    "data/news.json",
    "README.md",
]


def main() -> int:
    req = urllib.request.Request(ZIP_URL, headers={"User-Agent": "acg-radar-bootstrap"})
    raw = urllib.request.urlopen(req, timeout=90).read()
    with zipfile.ZipFile(io.BytesIO(raw)) as zf:
        for name in FILES:
            data = zf.read(name)
            os.makedirs(os.path.dirname(name) or ".", exist_ok=True)
            with open(os.path.join(os.getcwd(), name), "wb") as f:
                f.write(data)
            print(f"written {name} ({len(data)} bytes)")

    subprocess.run(["git", "config", "user.name", "github-actions[bot]"], check=True)
    subprocess.run(
        ["git", "config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"],
        check=True,
    )
    subprocess.run(["git", "add", *FILES], check=True)
    diff = subprocess.run(["git", "diff", "--cached", "--quiet"])
    if diff.returncode == 0:
        print("nothing to commit")
        return 0
    subprocess.run(
        ["git", "commit", "-m", "feat: 扩展至 14 款游戏 / 21 个来源并优化跨域兜底"],
        check=True,
    )
    for attempt in range(1, 4):
        subprocess.run(["git", "pull", "--rebase", "--autostash", "origin", "main"], check=False)
        pushed = subprocess.run(["git", "push", "origin", "main"])
        if pushed.returncode == 0:
            print("pushed to main")
            return 0
        print(f"push attempt {attempt} failed, retrying...")
        time.sleep(5)
    return 1


if __name__ == "__main__":
    sys.exit(main())
