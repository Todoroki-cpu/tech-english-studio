"""
Generate neural English audio (MP3) and exact sentence timestamps for EchoTech.

Usage:
    python scripts/generate_audio.py           # Synthesize missing/new units only
    python scripts/generate_audio.py --force   # Re-synthesize all units

Outputs:
    - audio/<unit-id>/full.mp3   (Full ~1-minute passage with natural continuous prosody)
    - audio/<unit-id>/key1.mp3   (Standalone Key Sentence 1 for Steps 1-3)
    - audio/<unit-id>/key2.mp3   (Standalone Key Sentence 2 for Steps 1-3)
    - js/units-data.js           (Enriched curriculum data with exact start/end timestamps)
"""

import asyncio
import json
import socket
import sys
from pathlib import Path
import aiohttp
import edge_tts

ROOT = Path(__file__).resolve().parent.parent
SEED_PATH = ROOT / "data" / "seed_units.json"
AUDIO_DIR = ROOT / "audio"
OUT_JS = ROOT / "js" / "units-data.js"


def load_existing_units() -> dict:
    if not OUT_JS.exists():
        return {}
    raw = OUT_JS.read_text(encoding="utf-8")
    marker = "window.SEED_UNITS = "
    if marker not in raw:
        return {}
    payload = raw.split(marker, 1)[1].rstrip().rstrip(";")
    try:
        items = json.loads(payload)
        return {u["id"]: u for u in items}
    except Exception:
        return {}


async def synthesize_with_sentence_boundaries(
    text: str, voice: str, out_path: Path, rate: str = "-6%", retries: int = 3
):
    """Synthesize MP3 using edge-tts over IPv4 and collect exact SentenceBoundary events."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    last_err = None
    for attempt in range(1, retries + 1):
        conn = aiohttp.TCPConnector(family=socket.AF_INET)
        try:
            communicate = edge_tts.Communicate(
                text,
                voice=voice,
                rate=rate,
                boundary="SentenceBoundary",
                connector=conn,
            )
            boundaries = []
            chunks = []
            async for chunk in communicate.stream():
                if chunk["type"] == "audio":
                    chunks.append(chunk["data"])
                elif chunk["type"] == "SentenceBoundary":
                    start_sec = chunk["offset"] / 10_000_000.0
                    dur_sec = chunk["duration"] / 10_000_000.0
                    boundaries.append({
                        "text": chunk["text"],
                        "start": round(start_sec, 2),
                        "end": round(start_sec + dur_sec, 2),
                    })
            if not chunks:
                raise RuntimeError("No audio bytes received")
            with open(out_path, "wb") as f:
                for b in chunks:
                    f.write(b)
            total_dur = round(boundaries[-1]["end"] + 0.35, 2) if boundaries else 0.0
            return boundaries, total_dur
        except Exception as e:
            last_err = e
            print(f"    Retry {attempt}/{retries} for {out_path.name} ({e})")
            await asyncio.sleep(1.5 * attempt)
        finally:
            await conn.close()
    raise last_err


def mp3_duration_sec(data: bytes) -> float:
    """edge-tts default output is 48 kbps CBR mono MP3, so duration = bytes * 8 / 48000."""
    return len(data) * 8 / 48000.0


async def synthesize_dialogue(unit: dict, out_path: Path, rate: str = "-6%"):
    """Synthesize each line with its speaker's voice, concatenate, return per-sentence (start, end)."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    speakers = unit["speakers"]
    default_voice = unit.get("voice", "en-US-AndrewNeural")
    blobs = []
    spans = []
    cursor = 0.0
    for s in unit["passage"]:
        voice = speakers.get(s.get("speaker"), {}).get("voice", default_voice)
        tmp = out_path.parent / "_line.mp3"
        await synthesize_with_sentence_boundaries(s["en"], voice, tmp, rate=rate)
        data = tmp.read_bytes()
        tmp.unlink()
        dur = mp3_duration_sec(data)
        blobs.append(data)
        spans.append((round(cursor, 2), round(cursor + dur, 2)))
        cursor += dur
    with open(out_path, "wb") as f:
        for b in blobs:
            f.write(b)
    return spans, round(cursor, 2)


def align_sentences(passage: list, boundaries: list) -> list:
    """Map SentenceBoundary timings to passage sentences (with safe fallback)."""
    if len(boundaries) == len(passage):
        return [(b["start"], b["end"]) for b in boundaries]

    total_end = boundaries[-1]["end"] if boundaries else max(len(passage) * 5.0, 1.0)
    total_chars = sum(len(s["en"]) for s in passage) or 1
    aligned = []
    cursor = 0.0
    for s in passage:
        dur = total_end * (len(s["en"]) / total_chars)
        aligned.append((round(cursor, 2), round(cursor + dur, 2)))
        cursor += dur
    return aligned


async def process_unit(unit: dict, existing_map: dict, force: bool, sem: asyncio.Semaphore) -> dict:
    uid = unit["id"]
    voice = unit.get("voice", "en-US-AndrewNeural")
    unit_dir = AUDIO_DIR / uid

    if not force and uid in existing_map:
        prev = existing_map[uid]
        full_ok = (unit_dir / "full.mp3").exists() and (unit_dir / "full.mp3").stat().st_size > 1000
        k1_ok = (unit_dir / "key1.mp3").exists() and (unit_dir / "key1.mp3").stat().st_size > 1000
        k2_ok = (unit_dir / "key2.mp3").exists() and (unit_dir / "key2.mp3").stat().st_size > 1000
        if full_ok and k1_ok and k2_ok and len(prev.get("passage", [])) == len(unit["passage"]):
            print(f"[{uid}] Cached (reusing existing MP3s & timestamps)")
            return prev

    async with sem:
        full_text = " ".join(s["en"] for s in unit["passage"])
        word_count = len(full_text.split())
        is_dialogue = bool(unit.get("dialogue"))

        print(f"[{uid}] Generating full passage ({word_count} words, voice={voice}, dialogue={is_dialogue})...")
        full_path = unit_dir / "full.mp3"
        if is_dialogue:
            aligned, total_dur = await synthesize_dialogue(unit, full_path, rate="-6%")
            boundaries = aligned  # exact per-line spans
        else:
            boundaries, total_dur = await synthesize_with_sentence_boundaries(
                full_text, voice, full_path, rate="-6%"
            )
            aligned = align_sentences(unit["passage"], boundaries)

        enriched_passage = []
        for sent, (st, en) in zip(unit["passage"], aligned):
            item = dict(sent)
            item["start"] = st
            item["end"] = en
            enriched_passage.append(item)

        enriched_keys = []
        for idx, ks in enumerate(unit["keySentences"]):
            target_sent = next(s for s in enriched_passage if s["id"] == ks["sentenceId"])
            key_filename = f"key{idx + 1}.mp3"
            key_path = unit_dir / key_filename
            key_voice = unit.get("speakers", {}).get(target_sent.get("speaker"), {}).get("voice", voice)
            _, key_dur = await synthesize_with_sentence_boundaries(
                target_sent["en"], key_voice, key_path, rate="-6%"
            )
            k_item = dict(ks)
            k_item["en"] = target_sent["en"]
            k_item["ja"] = target_sent["ja"]
            k_item["audioUrl"] = f"audio/{uid}/{key_filename}"
            k_item["durationSec"] = key_dur
            enriched_keys.append(k_item)

        result = dict(unit)
        result["wordCount"] = word_count
        result["durationSec"] = round(total_dur)
        result["audioUrl"] = f"audio/{uid}/full.mp3"
        result["passage"] = enriched_passage
        result["keySentences"] = enriched_keys
        match_note = (
            "EXACT"
            if len(boundaries) == len(unit["passage"])
            else f"FALLBACK ({len(boundaries)} vs {len(unit['passage'])})"
        )
        print(f"  [{uid}] Done! {total_dur:.1f}s | {match_note}")
        return result


async def main():
    force = "--force" in sys.argv
    with open(SEED_PATH, "r", encoding="utf-8") as f:
        seed_units = json.load(f)

    existing_map = load_existing_units()
    sem = asyncio.Semaphore(4)

    tasks = [process_unit(u, existing_map, force, sem) for u in seed_units]
    enriched = await asyncio.gather(*tasks)

    OUT_JS.parent.mkdir(parents=True, exist_ok=True)
    js_content = (
        "// Auto-generated by scripts/generate_audio.py\n"
        "window.SEED_UNITS = "
        + json.dumps(enriched, ensure_ascii=False, indent=2)
        + ";\n"
    )
    with open(OUT_JS, "w", encoding="utf-8") as f:
        f.write(js_content)

    print(f"\nWrote {len(enriched)} units to {OUT_JS}")


if __name__ == "__main__":
    asyncio.run(main())
