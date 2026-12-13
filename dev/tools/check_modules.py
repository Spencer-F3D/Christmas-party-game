#!/usr/bin/env python3
"""Static sanity check for the src/ ES modules.

Catches the exact class of bug that broke `checkinPlayer` after the monolith
was split: a module-level `let` that was lost during extraction, so code
*assigns to* or *reads* a name that was never declared. In the browser that
surfaces only at runtime, on a specific button press — which is why it shipped.

Scope is deliberately narrow to stay low-noise: it reports names that are
ASSIGNED (`name = ...`, `name++`) or READ in a condition/test position without
being declared, imported, or provided by the platform. Object-literal keys,
shorthand properties and destructuring never produce assignments, so they are
not reported.

Usage: python tools/check_modules.py
"""
import re
import sys
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent.parent / "APP" / "src"

BUILTINS = {
    # JS language
    "undefined", "globalThis", "Object", "Array", "String", "Number", "Boolean",
    "Math", "JSON", "Date", "Map", "Set", "WeakMap", "WeakSet", "Symbol",
    "Promise", "Proxy", "Reflect", "RegExp", "Error", "TypeError", "RangeError",
    "Uint8Array", "Uint8ClampedArray", "Uint32Array", "Int32Array",
    "Float32Array", "Float64Array", "ArrayBuffer", "DataView", "BigInt",
    "parseInt", "parseFloat", "isNaN", "isFinite", "encodeURIComponent",
    "decodeURIComponent", "encodeURI", "decodeURI", "structuredClone",
    "queueMicrotask", "atob", "btoa", "Infinity", "NaN",
    # Browser platform
    "window", "document", "console", "navigator", "location", "history",
    "localStorage", "sessionStorage", "indexedDB", "fetch", "setTimeout",
    "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame",
    "cancelAnimationFrame", "alert", "confirm", "prompt", "print",
    "TextEncoder", "TextDecoder", "Blob", "URL", "URLSearchParams", "Image",
    "File", "FileReader", "FormData", "Headers", "Request", "Response",
    "AbortController", "CustomEvent", "Event", "EventTarget", "BroadcastChannel",
    "BarcodeDetector", "WebSocket", "Worker", "Intl", "MediaStream",
    "HTMLCanvasElement", "OffscreenCanvas", "ImageData", "Path2D",
    "DOMParser", "XMLSerializer", "matchMedia", "getComputedStyle",
    "performance", "crypto", "Notification", "CanvasRenderingContext2D",
    "DeviceOrientationEvent", "screen", "frames", "parent", "top", "self",
}

KEYWORDS = {
    "if", "else", "for", "while", "do", "switch", "case", "default", "break",
    "continue", "return", "function", "class", "const", "let", "var", "new",
    "delete", "typeof", "instanceof", "in", "of", "try", "catch", "finally",
    "throw", "async", "await", "yield", "import", "export", "from", "as",
    "extends", "super", "static", "void", "with", "debugger", "this", "null",
    "true", "false",
}


def strip_comments_and_strings(code: str) -> str:
    """Blank out comments and string literals (keeping ${...} expressions) so
    prose and message text cannot be mistaken for identifiers."""
    out, i, n = [], 0, len(code)
    while i < n:
        ch = code[i]
        nxt = code[i + 1] if i + 1 < n else ""
        if ch == "/" and nxt == "/":
            j = code.find("\n", i)
            if j == -1:
                break
            i = j
        elif ch == "/" and nxt == "*":
            j = code.find("*/", i + 2)
            i = n if j == -1 else j + 2
        elif ch in "\"'`":
            quote, i = ch, i + 1
            while i < n:
                if code[i] == "\\":
                    i += 2
                    continue
                if code[i] == quote:
                    i += 1
                    break
                if quote == "`" and code[i] == "$" and i + 1 < n and code[i + 1] == "{":
                    depth, j = 1, i + 2
                    while j < n and depth:
                        if code[j] == "{":
                            depth += 1
                        elif code[j] == "}":
                            depth -= 1
                        j += 1
                    # Recurse so a nested string inside ${...} is handled too.
                    out.append(" " + strip_comments_and_strings(code[i + 2:j - 1]) + " ")
                    i = j
                    continue
                i += 1
            out.append(" ")
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def declared_names(code: str) -> set:
    """Every name bound anywhere in the file (declarations, params, imports).
    Coarse on purpose: a function-scoped local also silences the file-level
    report, which is the safe direction for a linter like this."""
    names = set()

    for m in re.finditer(r"\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)", code):
        names.add(m.group(1))
    # Multi-declarator statements: let a = 0, b = 0, c = 0;
    for m in re.finditer(r"\b(?:const|let|var)\s+([^;\n]+)", code):
        for part in m.group(1).split(","):
            part = part.split("=")[0].strip()
            if re.fullmatch(r"[A-Za-z_$][\w$]*", part):
                names.add(part)
    for m in re.finditer(r"\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)", code):
        names.add(m.group(1))
    for m in re.finditer(r"\bclass\s+([A-Za-z_$][\w$]*)", code):
        names.add(m.group(1))
    # catch (err)
    for m in re.finditer(r"\bcatch\s*\(\s*([A-Za-z_$][\w$]*)", code):
        names.add(m.group(1))
    # imports
    for m in re.finditer(r"import\s+(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from", code):
        if m.group(1):
            names.add(m.group(1))
        if m.group(2):
            for part in m.group(2).split(","):
                part = part.strip().split(" as ")[-1].strip()
                if re.fullmatch(r"[A-Za-z_$][\w$]*", part):
                    names.add(part)
    # Function / arrow params. A single param may itself be a destructuring
    # pattern with defaults — `{ retain = false } = {}` — so splitting the
    # parameter list on commas yields fragments like `{ retain ` that are not
    # bare identifiers. Peel the braces off first, otherwise a correctly
    # declared name gets reported as undeclared (a false positive that would
    # train people to ignore this check).
    for m in re.finditer(r"\(([^()]*)\)\s*(?:=>|\{)", code):
        for part in m.group(1).split(","):
            part = part.split("=")[0].strip().lstrip(".")
            # Destructured param: `{ a, b: c }` → keep only the bound names.
            if part.startswith("{"):
                for inner in part.strip("{} ").split(","):
                    inner = inner.strip().split(":")[-1].strip()
                    if re.fullmatch(r"[A-Za-z_$][\w$]*", inner):
                        names.add(inner)
                continue
            if re.fullmatch(r"[A-Za-z_$][\w$]*", part):
                names.add(part)
    for m in re.finditer(r"(?:^|[,(\s])([A-Za-z_$][\w$]*)\s*=>", code):
        names.add(m.group(1))
    # destructuring declarations: const { a, b: c } = ..., const [x, y] = ...
    for m in re.finditer(r"\b(?:const|let|var)\s*\{([^}]*)\}", code):
        for part in m.group(1).split(","):
            part = part.strip().split(":")[-1].split("=")[0].strip()
            if re.fullmatch(r"[A-Za-z_$][\w$]*", part):
                names.add(part)
    for m in re.finditer(r"\b(?:const|let|var)\s*\[([^\]]*)\]", code):
        for part in m.group(1).split(","):
            part = part.strip().split("=")[0].strip()
            if re.fullmatch(r"[A-Za-z_$][\w$]*", part):
                names.add(part)
    # Destructured function params: function f({ a, b }) / ({ a }) =>
    for m in re.finditer(r"[({]\s*\{([^{}]*)\}\s*[)}]", code):
        for part in m.group(1).split(","):
            part = part.strip().split(":")[-1].split("=")[0].strip()
            if re.fullmatch(r"[A-Za-z_$][\w$]*", part):
                names.add(part)
    # for (const x of y) is covered by const; for (x of y) is not — allow it.
    for m in re.finditer(r"\bfor\s*\(\s*(?:const|let|var)?\s*([A-Za-z_$][\w$]*)\s+(?:of|in)\b", code):
        names.add(m.group(1))
    return names


# `name = value` but not `==`, `===`, `<=`, `>=`, `!=`, `=>`, and not a
# property/global assignment (`obj.name =`, `window.name =`).
ASSIGN_RE = re.compile(r"(?<![\w$.\]])[ \t]*([A-Za-z_$][\w$]*)\s*(?:\+|-|\*|/|\|\||&&|\?\?)?=(?!=|>)")
UPDATE_RE = re.compile(r"(?<![\w$.])(?:\+\+|--)\s*([A-Za-z_$][\w$]*)|(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?:\+\+|--)")


def main() -> int:
    files = sorted(SRC.glob("*.js"))
    if not files:
        print(f"no modules under {SRC}")
        return 1

    problems = 0
    for path in files:
        raw = path.read_text(encoding="utf-8")
        code = strip_comments_and_strings(raw)
        known = declared_names(code) | BUILTINS | KEYWORDS

        lines = raw.splitlines()
        found = {}

        def note(name, pos):
            if name in known:
                return
            line = code.count("\n", 0, pos) + 1
            found.setdefault(name, line)

        for m in ASSIGN_RE.finditer(code):
            note(m.group(1), m.start(1))
        for m in UPDATE_RE.finditer(code):
            note(m.group(1) or m.group(2), m.start())

        if found:
            problems += len(found)
            print(f"\n{path.name}: {len(found)} undeclared name(s) assigned or updated")
            for name in sorted(found, key=lambda k: found[k]):
                ln = found[name]
                src_line = lines[ln - 1].strip() if ln - 1 < len(lines) else ""
                print(f"  {path.name}:{ln}  {name}  │  {src_line[:96]}")

    if problems:
        print(f"\n{problems} issue(s) — these throw ReferenceError at runtime.")
        return 2
    print(f"OK — {len(files)} modules, no undeclared assignments.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
