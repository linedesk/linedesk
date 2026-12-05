#!/usr/bin/env python3
"""Checks the app's text (core rule 10): every key the code passes to L(...) is in Resources/Localizable.xcstrings
with an English value, and no SwiftUI view gets English written in the code (Text("..."), Button("..."), ...).
Runs anywhere with Python 3; CI runs it before the build."""
import json
import pathlib
import re
import sys

root = pathlib.Path(__file__).resolve().parent.parent / "Linedesk"
catalog = json.loads((root / "Resources" / "Localizable.xcstrings").read_text())["strings"]
known = {k for k, v in catalog.items() if v.get("localizations", {}).get("en")}

KEY = re.compile(r'"([a-z][A-Za-z]*(?:\.[A-Za-z]+)+)"')
CALL = re.compile(r"\bL\(")
LITERAL_UI = re.compile(r'\b(Text|Button|Label|Section|Toggle|TextField|SecureField|Picker|Menu|LabeledContent)\(\s*"([^"\\]*[A-Za-z][^"\\]*)"')

problems = []
used = set()
for path in sorted(root.rglob("*.swift")):
    if "Demo" in path.parts:
        continue
    text = path.read_text()
    for m in CALL.finditer(text):
        # The first argument: up to the first comma or closing parenthesis at depth 0.
        depth, i, start = 0, m.end(), m.end()
        while i < len(text):
            c = text[i]
            if c in "([":
                depth += 1
            elif c in ")]":
                if depth == 0:
                    break
                depth -= 1
            elif c == "," and depth == 0:
                break
            i += 1
        for key in KEY.findall(text[start:i]):
            used.add(key)
            if key not in known:
                line = text.count("\n", 0, m.start()) + 1
                problems.append(f"{path.relative_to(root)}:{line}: key {key} is not in Localizable.xcstrings")
    for m in LITERAL_UI.finditer(text):
        # A string with only an interpolated image or value (no words) is fine.
        if re.fullmatch(r"(\\\([^)]*\)\)?|\s)*", m.group(2)):
            continue
        line = text.count("\n", 0, m.start()) + 1
        problems.append(f"{path.relative_to(root)}:{line}: English in the code: {m.group(0)}")

unused = sorted(known - used)
for key in unused:
    problems.append(f"Localizable.xcstrings: {key} is not used")

print("\n".join(problems) if problems else f"Strings: {len(used)} keys, all in the catalog.")
sys.exit(1 if problems else 0)
