#!/usr/bin/env python3
"""Renders assets/demo.gif and assets/demo.txt from a real run of the built CLI.

Developer-only: needs Python 3 with Pillow, Node 22+ and `bun run build` first.
The script creates a small fictional project in a temporary directory, runs
`node dist/cli.js` there and draws exactly what the commands printed. Nothing
is typed in by hand: when the CLI output changes, run this script again.

    python3 scripts/render-demo.py
"""
import json, os, shutil, subprocess, sys, tempfile, textwrap
from PIL import Image, ImageDraw, ImageFont

PKG = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLI = os.path.join(PKG, "dist", "cli.js")
if not os.path.exists(CLI):
    sys.exit("dist/cli.js is missing. Run `bun run build` first.")
VERSION = json.load(open(os.path.join(PKG, "package.json")))["version"]

FONT_DIRS = ["/usr/share/fonts/truetype/dejavu", "/Library/Fonts", "C:/Windows/Fonts"]
def font(name, size):
    for d in FONT_DIRS:
        p = os.path.join(d, name)
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    sys.exit(f"Font {name} not found; install DejaVu Sans Mono.")

# ---------------------------------------------------------------- real run
WORDS = "Change only the webhook: retry three times. Leave billing as it is.\n"
CONTRACT = {
    "task": {
        "words": WORDS.strip(),
        "scopeQuote": "Change only the webhook",
        "contextFiles": ["notes.md"],
        "conditions": [{"id": "retry", "path": "webhook.js", "contains": "retries", "present": True}],
        "runtimeChecks": [],
    },
    "mayChange": ["webhook.js"],
    "mustStay": ["billing.js"],
}
BEFORE = {
    "webhook.js": "export function handle(event) {\n  return { received: event.id };\n}\n",
    "billing.js": "export function charge(amount) {\n  return amount;\n}\n",
    "notes.md": "webhook.js receives events. billing.js is the billing core.\n",
}
# What the "AI" did in this fictional example: the asked change, and one nobody asked for.
AFTER = {
    "webhook.js": "export function handle(event, retries = 3) {\n  return { received: event.id, retries };\n}\n",
    "billing.js": "export function charge(amount) {\n  return amount * 1.02;\n}\n",
}
REPLY = "The webhook now retries three times.\n"

def write(root, name, text):
    with open(os.path.join(root, name), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)

def run(args, cwd):
    r = subprocess.run(["node", CLI, *args], cwd=cwd, capture_output=True, text=True, encoding="utf-8", timeout=30)
    return r.stdout, r.stderr, r.returncode

work = tempfile.mkdtemp(prefix="tronm-demo-")
project = os.path.join(work, "shop")
os.mkdir(project)
try:
    for name, text in BEFORE.items():
        write(project, name, text)
    write(project, "contract.json", json.dumps(CONTRACT, indent=2) + "\n")
    write(project, "words.txt", WORDS)
    out1, err1, code1 = run(["contract", "contract.json", "--dir", ".", "--bind"], project)
    if code1 != 0:
        sys.exit(f"bind failed: {err1}")
    write(work, "snapshot.json", out1)
    for name, text in AFTER.items():
        write(project, name, text)
    write(project, "reply.md", REPLY)
    out2, err2, code2 = run(["witness", "reply.md", "--dir", ".", "--contract", "../snapshot.json", "--words", "words.txt"], project)
finally:
    shutil.rmtree(work, ignore_errors=True)
if code2 != 2 or "held" not in out2:
    sys.exit(f"Expected a held contract (exit 2), got exit {code2}:\n{out2}\n{err2}")

CMD1 = "tronm contract contract.json --dir . --bind > ../snapshot.json"
NOTE = "# the AI edits webhook.js. It also edits billing.js, which nobody asked for."
CMD2 = "tronm witness reply.md --dir . --contract ../snapshot.json --words words.txt"
bound = [l for l in err1.strip().split("\n") if l.strip()]
receipt = out2.rstrip("\n").split("\n")
holds = [l for l in err2.split("\n") if l.startswith("Work contract holds:")]

transcript = "\n".join([
    f"# TRONM {VERSION}, built from source. `tronm` stands for `node dist/cli.js`.",
    "# Fictional three-file project. Complete output of both commands (stdout, then stderr).",
    "", "$ cat words.txt", WORDS.strip(), "",
    f"$ {CMD1}", err1.strip(), "", NOTE, "",
    f"$ {CMD2}", out2.rstrip("\n"), err2.strip(), f"(exit code {code2})", "",
])
transcript_path = os.path.join(PKG, "assets", "demo.txt")
readme_path = os.path.join(PKG, "README.md")
with open(transcript_path, encoding="utf-8") as f:
    old_transcript = f.read().rstrip("\n")
with open(readme_path, encoding="utf-8") as f:
    readme = f.read()
old_fence = "```text\n" + old_transcript + "\n```"
if readme.count(old_fence) != 1:
    sys.exit("README must contain exactly one complete previous demo transcript; no files replaced.")
with open(readme_path, "w", encoding="utf-8", newline="\n") as f:
    f.write(readme.replace(old_fence, "```text\n" + transcript.rstrip("\n") + "\n```", 1))
with open(transcript_path, "w", encoding="utf-8", newline="\n") as f:
    f.write(transcript)

# ---------------------------------------------------------------- drawing
W, H = 980, 430
BG = (13, 17, 23); BAR = (22, 27, 34); FG = (220, 226, 235); DIM = (125, 138, 158)
RED = (232, 72, 76); AMBER = (232, 180, 70); GREEN = (110, 200, 150); ACC = (120, 170, 255)
f = font("DejaVuSansMono.ttf", 14); fb = font("DejaVuSansMono-Bold.ttf", 14); fs = font("DejaVuSansMono.ttf", 12)
X, Y0, LH, COLS = 26, 58, 21, 110

def wrap(line):
    return textwrap.wrap(line, COLS, subsequent_indent="  ") or [""]

# The picture shows the receipt up to its code line and the hold reason. The closing "Evidence:" line and the
# other notes on stderr are left out of the picture and printed in full in demo.txt.
shown = [l for l in receipt if not l.startswith("Evidence:")]
SIGNALS = {"\U0001F534": RED, "\U0001F7E1": AMBER, "\U0001F7E2": GREEN}
out_lines = []  # (text, colour, bold, dot colour or None)
for i, l in enumerate(shown):
    dot = None
    for emoji, colour in SIGNALS.items():
        if l.startswith(emoji):
            dot, l = colour, l[len(emoji):].lstrip()
    for j, part in enumerate(wrap(l)):
        out_lines.append((part, FG if i == 0 else DIM if l.startswith(("TRONM step", "Code:")) else FG, i == 0, dot if j == 0 else None))
for l in holds:
    for part in wrap(l):
        out_lines.append((part, RED, True, None))
bound_lines = [p for l in bound for p in wrap(l)]

def frame(c1, n_bound, note, c2, n_out, cursor):
    im = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, W, 38], fill=BAR)
    for i, c in enumerate([RED, AMBER, GREEN]):
        d.ellipse([16 + i * 21, 13, 28 + i * 21, 25], fill=c)
    title = f"TRONM {VERSION} · work contract and step receipt · local, no network"
    d.text(((W - d.textlength(title, font=fs)) / 2, 12), title, font=fs, fill=DIM)
    y = Y0
    def prompt(txt, cur):
        nonlocal y
        d.text((X, y), "$", font=fb, fill=ACC); d.text((X + 18, y), txt, font=f, fill=FG)
        if cur:
            w = d.textlength(txt, font=f); d.rectangle([X + 20 + w, y + 2, X + 28 + w, y + 17], fill=FG)
        y += LH
    if c1 is not None: prompt(c1, cursor == 1)
    for l in bound_lines[:n_bound]:
        d.text((X, y), l, font=f, fill=DIM); y += LH
    if note:
        y += 8; d.text((X, y), NOTE, font=f, fill=AMBER); y += LH + 8
    if c2 is not None: prompt(c2, cursor == 2)
    for text, colour, bold, dot in out_lines[:n_out]:
        x = X
        if dot:
            d.ellipse([x, y + 3, x + 12, y + 15], fill=dot); x += 20
        d.text((x, y), text, font=fb if bold else f, fill=colour); y += LH
    d.line([0, H - 40, W, H - 40], fill=BAR)
    foot = "Fictional project · real CLI output · receipt up to its code line, then the hold reason · full text: assets/demo.txt"
    d.text((X, H - 28), foot, font=fs, fill=DIM)
    return im

frames, dur = [], []
def add(im, ms): frames.append(im); dur.append(ms)
full = frame(CMD1, len(bound_lines), True, CMD2, len(out_lines), 0)
add(full, 4000)  # first frame is the complete result, so a paused player still shows the example
add(frame("", 0, False, None, 0, 1), 600)
for i in range(3, len(CMD1) + 1, 3): add(frame(CMD1[:i], 0, False, None, 0, 1), 55)
add(frame(CMD1, 0, False, None, 0, 1), 350)
add(frame(CMD1, len(bound_lines), False, None, 0, 0), 1800)
add(frame(CMD1, len(bound_lines), True, None, 0, 0), 2600)
add(frame(CMD1, len(bound_lines), True, "", 0, 2), 500)
for i in range(3, len(CMD2) + 1, 3): add(frame(CMD1, len(bound_lines), True, CMD2[:i], 0, 2), 55)
add(frame(CMD1, len(bound_lines), True, CMD2, 0, 2), 450)
for n in range(1, len(out_lines) + 1): add(frame(CMD1, len(bound_lines), True, CMD2, n, 0), 240)
add(full, 5000)

palette = full.quantize(colors=48, dither=Image.Dither.NONE)
q = [fr.quantize(palette=palette, dither=Image.Dither.NONE) for fr in frames]
target = os.path.join(PKG, "assets", "demo.gif")
q[0].save(target, save_all=True, append_images=q[1:], duration=dur, loop=0, optimize=True)
if "--stills" in sys.argv:
    full.save(os.path.join(tempfile.gettempdir(), "tronm-demo-last.png"))
print(f"{len(frames)} frames · {sum(dur) / 1000:.1f} s · {os.path.getsize(target)} bytes · {target}")
