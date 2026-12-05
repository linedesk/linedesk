#!/usr/bin/env python3
"""Checks the app's text (core rule 10): every R.string / R.plurals key the code uses is in res/values/strings.xml,
every key there is used, and no composable gets English written in the code (Text("..."), contentDescription = "...",
label = "..."). Runs anywhere with Python 3; CI runs it before the build."""
import pathlib
import re
import sys
import xml.etree.ElementTree as ET

app = pathlib.Path(__file__).resolve().parent.parent / "app" / "src" / "main"
root = ET.parse(app / "res" / "values" / "strings.xml").getroot()
known = {(el.tag, el.get("name")) for el in root if el.tag in ("string", "plurals")}

USE = re.compile(r"\bR\.(string|plurals)\.([a-z0-9_]+)")
# A literal with letters passed to a text-showing call or parameter.
LITERAL = re.compile(
    r'\b(?:Text|stringResource|Toast\.makeText|setContentTitle|setContentText)\(\s*"([^"\\]*[A-Za-z]{2}[^"\\]*)"'
    r'|\b(?:contentDescription|label|title|placeholder|text)\s*=\s*"([^"\\]*[A-Za-z]{2}[^"\\]*)"'
)
# Code that is not words: ids, tags, routes, JSON keys, formats.
NOT_WORDS = re.compile(r"^[a-z0-9_.:/#\-%$]+$|^[A-Z0-9_]+$")

problems = []
used = set()
for path in sorted((app / "java").rglob("*.kt")):
    text = path.read_text()
    for kind, name in USE.findall(text):
        used.add((kind, name))
        if (kind, name) not in known:
            problems.append(f"{path.relative_to(app)}: R.{kind}.{name} is not in strings.xml")
    for m in LITERAL.finditer(text):
        words = m.group(1) or m.group(2)
        if NOT_WORDS.match(words):
            continue
        line = text.count("\n", 0, m.start()) + 1
        problems.append(f"{path.relative_to(app)}:{line}: English in the code: {m.group(0)}")

manifest = (app / "AndroidManifest.xml").read_text()
for name in re.findall(r"@string/([a-z0-9_]+)", manifest):
    used.add(("string", name))

for kind, name in sorted(known - used):
    problems.append(f"strings.xml: {kind} {name} is not used")

print("\n".join(problems) if problems else f"Strings: {len(used)} keys, all in strings.xml.")
sys.exit(1 if problems else 0)
