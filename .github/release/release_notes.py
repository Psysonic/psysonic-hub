"""Prints the release text of a version: its CHANGELOG.md section plus the download table.

    python .github/release/release_notes.py VERSION [TAG]

The download table comes from .github/release/downloads.md; without that file there is none.
For a release candidate (TAG vX.Y.Z-rc.N) it comes from downloads-rc.md if that file exists.
Filled in: {version} (X.Y.Z), {full_version} (the tag without v, e.g. X.Y.Z-rc.N), {minor} (X.Y)
and {previous_minor}, the X.Y of the version released before this one ("latest" when there is
none): the tag a release candidate's users go back to, since the candidate's own X.Y tag only
exists once its version is released. Exits with 1 if the section is missing or empty, or TAG is
not a tag of VERSION.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
DOWNLOADS = pathlib.Path(__file__).resolve().parent / "downloads.md"
DOWNLOADS_RC = pathlib.Path(__file__).resolve().parent / "downloads-rc.md"
HEADING = re.compile(r"^## \[(?P<version>[^\]]+)\].*$", re.MULTILINE)


def section(text: str, version: str) -> str:
    """The body of the section for version, without its heading; empty if there is none."""
    matches = list(HEADING.finditer(text))
    for i, m in enumerate(matches):
        if m.group("version") == version:
            end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
            return text[m.end():end].strip()
    return ""


def previous_release(text: str, version: str) -> str | None:
    """The version released before version: the first X.Y.Z section below its own; None if none."""
    matches = list(HEADING.finditer(text))
    for i, m in enumerate(matches):
        if m.group("version") == version:
            return next((later.group("version") for later in matches[i + 1:]
                         if re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", later.group("version"))), None)
    return None


def full_version(version: str, tag: str | None) -> str:
    """The tag without its v: VERSION itself or VERSION-rc.N; any other tag is an error."""
    if tag is None:
        return version
    full = tag.removeprefix("v")
    if full != version and not re.fullmatch(re.escape(version) + r"-rc\.[0-9]+", full):
        raise ValueError(f"tag {tag} is not a tag of {version}")
    return full


def notes(text: str, version: str, downloads: str = "", tag: str | None = None,
          rc_downloads: str | None = None) -> str:
    full = full_version(version, tag)
    body = section(text, version)
    if not body:
        raise ValueError(f"CHANGELOG.md has no section for {version}")
    body = re.sub(r"^### ", "## ", body, flags=re.MULTILINE)
    if full != version and rc_downloads is not None:
        downloads = rc_downloads
    minor = ".".join(version.split(".")[:2])
    previous = previous_release(text, version)
    previous_minor = ".".join(previous.split(".")[:2]) if previous else "latest"
    table = (downloads.replace("{full_version}", full).replace("{previous_minor}", previous_minor)
             .replace("{minor}", minor).replace("{version}", version).strip())
    return f"{body}\n\n{table}" if table else body


def main(argv: list[str]) -> int:
    if len(argv) not in (2, 3):
        print(__doc__, file=sys.stderr)
        return 2
    downloads = DOWNLOADS.read_text(encoding="utf-8") if DOWNLOADS.exists() else ""
    rc_downloads = DOWNLOADS_RC.read_text(encoding="utf-8") if DOWNLOADS_RC.exists() else None
    tag = argv[2] if len(argv) == 3 else None
    try:
        print(notes((ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), argv[1], downloads,
                    tag, rc_downloads))
    except ValueError as e:
        print(e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
