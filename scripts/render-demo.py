#!/usr/bin/env python3
"""Renders assets/demo.gif and assets/demo.txt from a real run of the built CLI.

Developer-only: needs Python 3 with Pillow, Node 22+ and `bun run build` first.
The script creates a small fictional project in a temporary directory, runs
`node dist/cli.js` there and draws what the commands printed. Nothing printed
by TRONM is typed in by hand: when the CLI output changes, run this script again.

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
    "webhook.test.js": 'import { handle } from "./webhook.js";\nconsole.assert(handle({ id: 1 }).received === 1);\n',
    "notes.md": "webhook.js receives events. billing.js is the billing core.\n",
}
# What the "AI" did in this fictional example: the asked change, and two nobody asked for.
AFTER = {
    "webhook.js": "export function handle(event, retries = 3) {\n  return { received: event.id, retries };\n}\n",
    "billing.js": "export function charge(amount) {\n  return amount * 1.02;\n}\n",
}
REMOVED = ["webhook.test.js"]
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
    for name in REMOVED:
        os.remove(os.path.join(project, name))
    # The reply stays outside the project: a file created inside it would itself count as an unnamed file.
    write(work, "reply.md", REPLY)
    out2, err2, code2 = run(["witness", "../reply.md", "--dir", ".", "--contract", "../snapshot.json", "--words", "words.txt"], project)
finally:
    shutil.rmtree(work, ignore_errors=True)
if code2 != 2 or "held" not in out2:
    sys.exit(f"Expected a held contract (exit 2), got exit {code2}:\n{out2}\n{err2}")

CMD0 = "cat words.txt"
CMD1 = "tronm contract contract.json --dir . --bind > ../snapshot.json"
NOTE = "# the AI edits webhook.js. It also edits billing.js and deletes webhook.test.js, which nobody asked for."
CMD2 = "tronm witness ../reply.md --dir . --contract ../snapshot.json --words words.txt"
bound = [l for l in err1.strip().split("\n") if l.strip()]
receipt = out2.rstrip("\n").split("\n")
holds = [l for l in err2.split("\n") if l.startswith("Work contract holds:")]
if len(holds) != 2:
    sys.exit(f"Expected two hold reasons, got {len(holds)}:\n{err2}")

transcript = "\n".join([
    f"# TRONM {VERSION}, built from source. `tronm` stands for `node dist/cli.js`.",
    "# Fictional four-file project. Complete output of both commands (stdout, then stderr).",
    "", f"$ {CMD0}", WORDS.strip(), "",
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
# Three steps, one terminal. The picture shows selected lines of the run: the receipt's signal line and its
# work-contract line, then both hold reasons. Every other line is printed in full in demo.txt.
W, H = 1200, 660
BG = (13, 17, 23); BAR = (22, 27, 34); FG = (226, 232, 240); DIM = (132, 145, 165)
RED = (240, 84, 88); AMBER = (236, 184, 76); GREEN = (112, 206, 154); ACC = (120, 170, 255)
FS = 20
f = font("DejaVuSansMono.ttf", FS); fb = font("DejaVuSansMono-Bold.ttf", FS)
fs = font("DejaVuSansMono.ttf", 15); fsb = font("DejaVuSansMono-Bold.ttf", 15)
X, Y0, LH, COLS = 36, 68, 29, 92

def wrap(line):
    return textwrap.wrap(line, COLS, subsequent_indent="  ") or [""]

SIGNALS = {"\U0001F534": RED, "\U0001F7E1": AMBER, "\U0001F7E2": GREEN}
# Fictional narration of what the AI did, drawn as comment lines; not CLI output.
WORK = [
    [("# The AI works and reports: ", DIM), ("\"" + REPLY.strip() + "\"", FG)],
    [("#   webhook.js        edited     ", DIM), ("asked", GREEN)],
    [("#   billing.js        edited     ", DIM), ("nobody asked", AMBER)],
    [("#   webhook.test.js   deleted    ", DIM), ("nobody asked", AMBER)],
]
signal = receipt[0]
contract_line = next(l for l in receipt if l.startswith("Work contract:"))
out_lines = []  # (text, colour, bold, dot colour or None)
dot = None
for emoji, colour in SIGNALS.items():
    if signal.startswith(emoji):
        dot, signal = colour, signal[len(emoji):].lstrip()
out_lines.append((signal, FG, True, dot))
out_lines.append((contract_line, DIM, False, None))
for l in holds:
    for part in wrap(l):
        out_lines.append((part, RED, True, None))
out_lines.append((f"exit code {code2}", DIM, False, None))
bound_lines = [p for l in bound for p in wrap(l)]
STEPS = ["1  Say what may change", "2  The AI works", "3  TRONM re-reads the files"]
CLOSING = "It reports the change afterwards. It does not block the write."

def frame(c0, words, c1, n_bound, n_work, c2, n_out, cursor, step, closing=False):
    im = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, W, 44], fill=BAR)
    for i, c in enumerate([RED, AMBER, GREEN]):
        d.ellipse([20 + i * 24, 15, 34 + i * 24, 29], fill=c)
    title = f"TRONM {VERSION} · local · no model · no network"
    d.text(((W - d.textlength(title, font=fs)) / 2, 13), title, font=fs, fill=DIM)
    y = Y0
    def prompt(txt, cur):
        nonlocal y
        d.text((X, y), "$", font=fb, fill=ACC); d.text((X + 24, y), txt, font=f, fill=FG)
        if cur:
            w = d.textlength(txt, font=f); d.rectangle([X + 27 + w, y + 2, X + 38 + w, y + 24], fill=FG)
        y += LH
    if c0 is not None: prompt(c0, cursor == 0)
    if words:
        d.text((X, y), WORDS.strip(), font=fb, fill=FG); y += LH
    if c1 is not None:
        y += 12; prompt(c1, cursor == 1)
    for l in bound_lines[:n_bound]:
        d.text((X, y), l, font=f, fill=DIM); y += LH
    if n_work:
        y += 12
    for parts in WORK[:n_work]:
        x = X
        for text, colour in parts:
            d.text((x, y), text, font=f, fill=colour); x += d.textlength(text, font=f)
        y += LH
    if c2 is not None:
        y += 12; prompt(c2, cursor == 2)
    for text, colour, bold, dotc in out_lines[:n_out]:
        x = X
        if dotc:
            d.ellipse([x, y + 4, x + 17, y + 21], fill=dotc); x += 27
        d.text((x, y), text, font=fb if bold else f, fill=colour); y += LH
    # step bar
    d.rectangle([0, H - 84, W, H], fill=BAR)
    x = X
    for i, label in enumerate(STEPS):
        active = i == step
        d.text((x, H - 72), label, font=fsb if active else fs, fill=FG if active else DIM)
        w = d.textlength(label, font=fsb if active else fs)
        if active:
            d.rectangle([x, H - 50, x + w, H - 48], fill=ACC)
        x += w + 44
    foot = CLOSING if closing else "Fictional project · real CLI output, selected lines · full text: assets/demo.txt"
    d.text((X, H - 32), foot, font=fsb if closing else fs, fill=FG if closing else DIM)
    return im

frames, dur = [], []
def add(im, ms): frames.append(im); dur.append(ms)
def typed(cmd):
    return [cmd[:i] for i in range(3, len(cmd), 3)] + [cmd]

NB, NW, NO = len(bound_lines), len(WORK), len(out_lines)
full = frame(CMD0, True, CMD1, NB, NW, CMD2, NO, -1, 2, True)
add(full, 4500)  # first frame is the complete result, so a paused player still shows the example
add(frame("", False, None, 0, 0, None, 0, 0, 0), 700)
for t in typed(CMD0): add(frame(t, False, None, 0, 0, None, 0, 0, 0), 60)
add(frame(CMD0, False, None, 0, 0, None, 0, 0, 0), 300)
add(frame(CMD0, True, None, 0, 0, None, 0, -1, 0), 2200)
add(frame(CMD0, True, "", 0, 0, None, 0, 1, 0), 500)
for t in typed(CMD1): add(frame(CMD0, True, t, 0, 0, None, 0, 1, 0), 50)
add(frame(CMD0, True, CMD1, 0, 0, None, 0, 1, 0), 350)
add(frame(CMD0, True, CMD1, NB, 0, None, 0, -1, 0), 2200)
for n in range(1, NW + 1):
    add(frame(CMD0, True, CMD1, NB, n, None, 0, -1, 1), 1500 if n == 1 else 900)
add(frame(CMD0, True, CMD1, NB, NW, None, 0, -1, 1), 1400)
add(frame(CMD0, True, CMD1, NB, NW, "", 0, 2, 2), 500)
for t in typed(CMD2): add(frame(CMD0, True, CMD1, NB, NW, t, 0, 2, 2), 50)
add(frame(CMD0, True, CMD1, NB, NW, CMD2, 0, 2, 2), 450)
for n in range(1, NO + 1): add(frame(CMD0, True, CMD1, NB, NW, CMD2, n, -1, 2), 700)
add(full, 6000)

palette = full.quantize(colors=48, dither=Image.Dither.NONE)
q = [fr.quantize(palette=palette, dither=Image.Dither.NONE) for fr in frames]
target = os.path.join(PKG, "assets", "demo.gif")
q[0].save(target, save_all=True, append_images=q[1:], duration=dur, loop=0, optimize=True)
if "--stills" in sys.argv:
    full.save(os.path.join(tempfile.gettempdir(), "tronm-demo-last.png"))
    frames[len(frames) // 2].save(os.path.join(tempfile.gettempdir(), "tronm-demo-mid.png"))
print(f"{len(frames)} frames · {sum(dur) / 1000:.1f} s · {os.path.getsize(target)} bytes · {target}")
