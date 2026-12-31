#!/usr/bin/env python3
"""Validate all JSON data files and lesson schemas for 日語舟 (stdlib only)."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
LESSONS_DIR = DATA_DIR / "lessons"

RUBY_PATTERN = re.compile(r"\{([^{}|]+)\|([^{}|]+)\}")


def check_ruby_strings(obj, path_label: str, errors: list[str]) -> None:
    """Recursively verify every {漢字|かんじ} annotation is balanced and non-empty."""
    if isinstance(obj, str):
        # Remove valid ruby tokens first, then ensure no stray braces remain
        remainder = RUBY_PATTERN.sub("", obj)
        if "{" in remainder or "}" in remainder:
            errors.append(f"{path_label}: malformed ruby syntax in {obj!r}")
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            check_ruby_strings(item, f"{path_label}[{i}]", errors)
    elif isinstance(obj, dict):
        for k, v in obj.items():
            check_ruby_strings(v, f"{path_label}.{k}", errors)


def load_json(path: Path, errors: list[str]):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        errors.append(f"{path.relative_to(ROOT)}: invalid JSON ({exc})")
        return None


def validate_mcq(q: dict, label: str, errors: list[str]) -> None:
    if not isinstance(q, dict):
        errors.append(f"{label}: expected object")
        return
    for key in ("id", "promptJp", "options", "answerIndex", "explanation"):
        if key not in q:
            errors.append(f"{label}: missing required field '{key}'")
    opts = q.get("options", [])
    if not isinstance(opts, list) or len(opts) < 2:
        errors.append(f"{label}: 'options' must be a list with at least 2 entries")
    ans = q.get("answerIndex")
    if not isinstance(ans, int) or not (0 <= ans < len(opts)):
        errors.append(f"{label}: 'answerIndex' ({ans!r}) out of bounds for {len(opts)} options")


def validate_lesson(path: Path, errors: list[str], warnings: list[str]) -> dict | None:
    rel = str(path.relative_to(ROOT))
    data = load_json(path, errors)
    if not isinstance(data, dict):
        return None

    for key in (
        "date",
        "weekday",
        "issueNo",
        "category",
        "headline",
        "headlineZh",
        "source",
        "article",
        "keyPoints",
        "impact",
        "vocab",
        "grammar",
        "quiz",
    ):
        if key not in data:
            errors.append(f"{rel}: missing top-level field '{key}'")

    # Source URL check
    src = data.get("source") or {}
    url = src.get("url", "")
    if not isinstance(url, str) or not url.startswith("https://"):
        errors.append(f"{rel}: source.url must start with https:// (got {url!r})")

    # Article sentences
    sentences = (data.get("article") or {}).get("sentences", [])
    if not isinstance(sentences, list) or len(sentences) < 3:
        errors.append(f"{rel}: article.sentences must have at least 3 sentences")
    for idx, s in enumerate(sentences):
        if not s.get("jp") or not s.get("zh"):
            errors.append(f"{rel}: article.sentences[{idx}] missing jp or zh")
        bd = s.get("breakdown")
        if bd is None:
            warnings.append(f"{rel}: article.sentences[{idx}] missing optional 'breakdown'")
        elif not isinstance(bd, list):
            errors.append(f"{rel}: article.sentences[{idx}].breakdown must be a list")
        else:
            for b_idx, item in enumerate(bd):
                if (
                    not isinstance(item, dict)
                    or not str(item.get("part", "")).strip()
                    or not str(item.get("note", "")).strip()
                ):
                    errors.append(
                        f"{rel}: article.sentences[{idx}].breakdown[{b_idx}] must have non-empty 'part' and 'note'"
                    )

    # Vocab check
    vocab = data.get("vocab", [])
    if not isinstance(vocab, list) or not (4 <= len(vocab) <= 6):
        errors.append(f"{rel}: vocab must contain 4–6 items (got {len(vocab)})")
    elif len(vocab) != 5:
        warnings.append(f"{rel}: vocab has {len(vocab)} items (recommended: 5)")

    for idx, v in enumerate(vocab):
        for k in ("id", "word", "reading", "pos", "meaning", "inArticle", "collocations", "example"):
            if k not in v:
                errors.append(f"{rel}: vocab[{idx}] missing '{k}'")

    # Grammar check
    grammar = data.get("grammar") or {}
    for k in ("id", "pattern", "meaning", "connection", "nuance", "examples"):
        if k not in grammar:
            errors.append(f"{rel}: grammar missing '{k}'")
    if len(grammar.get("examples", [])) < 2:
        warnings.append(f"{rel}: grammar.examples has fewer than 2 items")

    # Quiz checks
    quiz = data.get("quiz") or {}
    for i, q in enumerate(quiz.get("vocabFill", [])):
        validate_mcq(q, f"{rel}: quiz.vocabFill[{i}]", errors)
    if "grammarChoice" in quiz and quiz["grammarChoice"] is not None:
        validate_mcq(quiz["grammarChoice"], f"{rel}: quiz.grammarChoice", errors)
    if "readingComp" in quiz and quiz["readingComp"] is not None:
        validate_mcq(quiz["readingComp"], f"{rel}: quiz.readingComp", errors)
    for i, q in enumerate(quiz.get("reviewRecall", [])):
        validate_mcq(q, f"{rel}: quiz.reviewRecall[{i}]", errors)

    scramble = quiz.get("grammarScramble")
    if isinstance(scramble, dict):
        tokens = scramble.get("tokens", [])
        order = scramble.get("correctOrder", [])
        if not isinstance(tokens, list) or len(tokens) < 2:
            errors.append(f"{rel}: quiz.grammarScramble.tokens must have >= 2 tokens")
        if sorted(order) != list(range(len(tokens))):
            errors.append(
                f"{rel}: quiz.grammarScramble.correctOrder ({order}) must be a permutation of 0..{len(tokens) - 1}"
            )

    wc = quiz.get("writingChallenge") or {}
    for k in ("promptZh", "requiredGrammar", "samples"):
        if k not in wc:
            errors.append(f"{rel}: quiz.writingChallenge missing '{k}'")

    # Ruby syntax across entire lesson
    check_ruby_strings(data, rel, errors)
    return data


def main() -> int:
    errors: list[str] = []
    warnings: list[str] = []

    index_path = LESSONS_DIR / "index.json"
    progress_path = DATA_DIR / "progress.json"
    curriculum_path = DATA_DIR / "curriculum_n5_n4.json"

    index_data = load_json(index_path, errors)
    progress_data = load_json(progress_path, errors)
    curriculum_data = load_json(curriculum_path, errors)

    if isinstance(progress_data, dict):
        for key in ("version", "items", "quizHistory", "writingSubmissions"):
            if key not in progress_data:
                errors.append(f"data/progress.json: missing '{key}'")

    if isinstance(curriculum_data, dict):
        patterns = curriculum_data.get("patterns", [])
        if not isinstance(patterns, list) or len(patterns) < 10:
            errors.append("data/curriculum_n5_n4.json: expected list of >= 10 patterns")

    lesson_files = sorted(
        p for p in LESSONS_DIR.glob("*.json") if p.name != "index.json"
    )
    if not lesson_files:
        errors.append("data/lessons/: no lesson JSON files found")

    validated_dates: set[str] = set()
    for lf in lesson_files:
        data = validate_lesson(lf, errors, warnings)
        if data and "date" in data:
            validated_dates.add(data["date"])

    if isinstance(index_data, dict):
        latest = index_data.get("latest")
        entries = index_data.get("lessons", [])
        if not entries:
            errors.append("data/lessons/index.json: 'lessons' cannot be empty")
        entry_dates = set()
        for entry in entries:
            rel_p = entry.get("path", "")
            if not (ROOT / rel_p).exists():
                errors.append(f"data/lessons/index.json: path does not exist: {rel_p}")
            entry_dates.add(entry.get("date"))
        if latest not in entry_dates:
            errors.append(f"data/lessons/index.json: latest ({latest!r}) not found in lessons list")
        missing_in_index = validated_dates - entry_dates
        for d in sorted(missing_in_index):
            warnings.append(f"lesson date {d} exists on disk but is missing from index.json")

    for w in warnings:
        print(f"[WARN] {w}")

    if errors:
        print(f"\n[FAIL] Validation failed with {len(errors)} error(s):")
        for e in errors:
            print(f"  - {e}")
        return 1

    print(
        f"[OK] Validated {len(lesson_files)} lesson(s), "
        f"{len((progress_data or {}).get('items', {}))} tracked item(s), "
        f"{len((curriculum_data or {}).get('patterns', []))} grammar pattern(s)."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
