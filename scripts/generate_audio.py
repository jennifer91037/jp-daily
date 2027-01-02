#!/usr/bin/env python3
"""Generate natural Neural Japanese MP3 narration for 日語舟 lessons via edge-tts."""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
from pathlib import Path

try:
    import edge_tts
except ImportError:
    print(
        "[ERROR] edge-tts is not installed. Run inside .venv:\n"
        "  .venv/bin/python3 scripts/generate_audio.py",
        file=sys.stderr,
    )
    sys.exit(1)

ROOT = Path(__file__).resolve().parent.parent
LESSONS_DIR = ROOT / "data" / "lessons"
AUDIO_DIR = ROOT / "audio"

VOICE_MAP = {
    "nanami": "ja-JP-NanamiNeural",
    "keita": "ja-JP-KeitaNeural",
}
DEFAULT_VOICE = "ja-JP-NanamiNeural"
DEFAULT_RATE = "-5%"

RUBY_RE = re.compile(r"\{([^{}|]+)\|([^{}|]+)\}")


def clean_for_tts(raw: str) -> str:
    """Strip {漢字|かんじ} ruby markup and normalize dashes for natural Japanese phrasing."""
    if not raw:
        return ""
    text = RUBY_RE.sub(r"\1", raw)
    text = re.sub(r"[—―－–]+", "、", text)
    text = text.replace("（", "、").replace("）", "、")
    text = text.replace("「", "").replace("」", "")
    text = re.sub(r"[、]{2,}", "、", text)
    text = re.sub(r"\s+", " ", text).strip()
    text = text.strip("、")
    return text


async def synthesize_clip(text: str, out_path: Path, voice: str, rate: str) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
    await communicate.save(str(out_path))


def collect_lesson_clips(lesson: dict) -> list[tuple[str, str]]:
    """Return ordered list of (clip_key, spoken_text) matching js/app.js clip keys."""
    clips: list[tuple[str, str]] = []

    for idx, s in enumerate((lesson.get("article") or {}).get("sentences") or []):
        spoken = clean_for_tts(s.get("jp", ""))
        if spoken:
            clips.append((f"s{idx}", spoken))

    for v in lesson.get("vocab") or []:
        vid = str(v.get("id", "")).strip()
        if not vid:
            continue
        word_key = vid if vid.startswith("v_") else f"v_{vid}"
        word_text = clean_for_tts(v.get("word", ""))
        if word_text:
            clips.append((word_key, word_text))

        ex_text = clean_for_tts((v.get("example") or {}).get("jp", ""))
        if ex_text:
            clips.append((f"{word_key}_ex", ex_text))

    grammar = lesson.get("grammar") or {}
    for idx, ex in enumerate(grammar.get("examples") or []):
        ex_text = clean_for_tts(ex.get("jp", ""))
        if ex_text:
            clips.append((f"g_ex{idx}", ex_text))

    return clips


async def process_lesson(lesson_path: Path, voice: str, rate: str, force: bool) -> int:
    lesson = json.loads(lesson_path.read_text(encoding="utf-8"))
    date = lesson.get("date") or lesson_path.stem
    out_dir = AUDIO_DIR / date
    out_dir.mkdir(parents=True, exist_ok=True)

    clips = collect_lesson_clips(lesson)
    manifest_clips: dict[str, str] = {}
    generated = 0

    for key, text in clips:
        rel_path = f"audio/{date}/{key}.mp3"
        out_path = ROOT / rel_path
        if force or not out_path.exists() or out_path.stat().st_size == 0:
            await synthesize_clip(text, out_path, voice, rate)
            generated += 1
            print(f"  [gen] {rel_path} ({out_path.stat().st_size:,} B)")
        else:
            print(f"  [skip] {rel_path}")
        manifest_clips[key] = rel_path

    manifest = {
        "date": date,
        "voice": voice,
        "rate": rate,
        "clips": manifest_clips,
    }
    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"[OK] {date}: {len(manifest_clips)} clip(s) ready ({generated} generated).")
    return generated


async def async_main(args: argparse.Namespace) -> int:
    voice = VOICE_MAP.get(args.voice.lower(), args.voice)
    if args.dates:
        targets = []
        for d in args.dates:
            p = LESSONS_DIR / (d if d.endswith(".json") else f"{d}.json")
            if not p.exists():
                print(f"[ERROR] Lesson file not found: {p}", file=sys.stderr)
                return 1
            targets.append(p)
    else:
        targets = sorted(
            p for p in LESSONS_DIR.glob("*.json") if p.name != "index.json"
        )

    if not targets:
        print("[ERROR] No lesson JSON files found.", file=sys.stderr)
        return 1

    total_gen = 0
    for p in targets:
        print(f"Processing {p.relative_to(ROOT)} with voice={voice}, rate={args.rate}...")
        total_gen += await process_lesson(p, voice, args.rate, args.force)

    print(f"Done. Total newly generated clips: {total_gen}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate Neural Japanese MP3 audio for 日語舟")
    parser.add_argument("dates", nargs="*", help="Lesson dates (e.g. 2027-01-01). Defaults to all.")
    parser.add_argument("--voice", default="nanami", help="Voice alias (nanami/keita) or full edge-tts voice name.")
    parser.add_argument("--rate", default=DEFAULT_RATE, help="Base speaking rate (default: -5%%).")
    parser.add_argument("--force", action="store_true", help="Regenerate existing MP3 clips.")
    return asyncio.run(async_main(parser.parse_args()))


if __name__ == "__main__":
    sys.exit(main())
