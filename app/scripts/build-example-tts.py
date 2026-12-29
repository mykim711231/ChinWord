"""Generate Mandarin example MP3s locally. See Doc/EXAMPLE_AUDIO.md."""

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile
from concurrent.futures import ProcessPoolExecutor

APP = Path(__file__).resolve().parents[1]
DATA = APP / "src/data"
OUT = APP / "public/tts"
MODEL = "zh_CN-cn_aishell3-medium.onnx"
REV = "be77d1b11c7bc242a6c897c513e1fd8f23aac0e3"
BASE = f"https://huggingface.co/writeAPoemForYou/piper-voices-zh-AISHELL-3/resolve/{REV}/zh/zh_CN/cn_aishell3/medium"
HASHES = {
    MODEL: "f46e009dcfcaa0f8c5e6eefe23dabc36296c69123ea22df82d31078ab6e0174f",
    MODEL + ".json": "54ec178cb1aa0aea290e41e639240b60b2a5fc55087d9957a718817d9f8bafd6",
}
TABLES = ("bopomofo_to_pinyin_wo_tune_dict.json", "char_bopomofo_dict.json",
          "bert-base-chinese_s2t_dict.txt")
VOICE = None
REFRESH_OVERRIDES = False
G2P_OVERRIDES = {
    # g2pW reads the aspect particle in 上了当 as liǎo in this sentence.
    "骗子设下的圈套让他上了当。": ("了", "le5"),
}


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def prepare(root):
    from piper_tts.phonemize_chinese import download_model

    root.mkdir(parents=True, exist_ok=True)
    for name, expected in HASHES.items():
        path = root / name
        if not path.exists():
            with urllib.request.urlopen(f"{BASE}/{name}?download=true") as src:
                with path.open("wb") as dst:
                    shutil.copyfileobj(src, dst)
        if digest(path) != expected:
            raise RuntimeError(f"Model checksum mismatch: {path}")
    g2pw = root / "g2pW"
    download_model(g2pw)
    if digest(g2pw / "g2pw.onnx") != "367b87bfb59826590d1d85bd19a21d46aad3332fb364eca0c61d93cabe1d0323":
        raise RuntimeError("Unexpected g2pw model checksum")
    if not all((g2pw / name).exists() for name in TABLES):
        subprocess.run([sys.executable, "-m", "pip", "download", "--no-deps",
                        "--only-binary=:all:", "--dest", str(root), "g2pW==0.1.2"], check=True)
        with zipfile.ZipFile(next(root.glob("g2pw-0.1.2-*.whl"))) as wheel:
            for item in wheel.namelist():
                name = PurePosixPath(item).name
                if name in TABLES:
                    (g2pw / name).write_bytes(wheel.read(item))


def init_worker(root, refresh_overrides=False):
    global VOICE, REFRESH_OVERRIDES
    REFRESH_OVERRIDES = refresh_overrides
    import onnxruntime as ort
    from piper_tts import PiperVoice
    from piper_tts.config import PiperConfig
    from piper_tts.voice import ESPEAK_DATA_DIR

    root = Path(root)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(root / MODEL), sess_options=options,
                                   providers=["CPUExecutionProvider"])
    config = PiperConfig.from_dict(json.loads((root / (MODEL + ".json")).read_text(encoding="utf-8")))
    VOICE = PiperVoice(session=session, config=config, espeak_data_dir=ESPEAK_DATA_DIR,
                       download_dir=root)
    from piper_tts.phonemize_chinese import ChinesePhonemizer
    phonemizer = ChinesePhonemizer(root / "g2pW")
    original_g2p = phonemizer.g2p

    def corrected_g2p(text):
        result = original_g2p(text)
        if text in G2P_OVERRIDES:
            char, reading = G2P_OVERRIDES[text]
            result[0][text.index(char)] = reading
        return result

    phonemizer.g2p = corrected_g2p
    VOICE._chinese_phonemizer = phonemizer


def render(text):
    import lameenc
    from piper_tts.config import SynthesisConfig

    name = hashlib.sha1(text.encode("utf-8")).hexdigest()[:12] + ".mp3"
    path = OUT / name
    if path.exists() and path.stat().st_size > 500 and not (
        REFRESH_OVERRIDES and text in G2P_OVERRIDES
    ):
        return text, name, None
    try:
        encoder = lameenc.Encoder()
        encoder.set_bit_rate(64)
        encoder.set_in_sample_rate(22050)
        encoder.set_channels(1)
        encoder.set_quality(2)
        chunks = []
        for audio in VOICE.synthesize(text, syn_config=SynthesisConfig(speaker_id=0)):
            chunks.append(bytes(encoder.encode(audio.audio_int16_bytes)))
        chunks.append(bytes(encoder.flush()))
        payload = b"".join(chunks)
        if len(payload) <= 500:
            raise RuntimeError("Empty audio")
        tmp = path.with_suffix(f".{os.getpid()}.tmp")
        tmp.write_bytes(payload)
        os.replace(tmp, path)
        return text, name, None
    except Exception as exc:
        return text, name, str(exc)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--refresh-overrides", action="store_true",
                        help="Regenerate files with explicit pronunciation overrides")
    args = parser.parse_args()
    if args.workers < 1:
        parser.error("--workers must be positive")
    prepare(args.model_dir)
    texts = set()
    for file in ("hsk-theme-vocab.json", "hsk-theme-idioms.json"):
        groups = json.loads((DATA / file).read_text(encoding="utf-8"))
        texts.update(e["example"]["zh"].strip() for g in groups for e in g["entries"]
                     if e.get("example", {}).get("zh", "").strip())
    OUT.mkdir(parents=True, exist_ok=True)
    manifest_path = DATA / "zh-tts-manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    def checkpoint():
        tmp = manifest_path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        for attempt in range(20):
            try:
                os.replace(tmp, manifest_path)
                break
            except PermissionError:
                if attempt == 19:
                    raise
                time.sleep(0.25 * (attempt + 1))
    errors = []
    with ProcessPoolExecutor(max_workers=args.workers, initializer=init_worker,
                             initargs=(str(args.model_dir.resolve()), args.refresh_overrides)) as pool:
        for i, (text, name, error) in enumerate(pool.map(render, sorted(texts), chunksize=4), 1):
            if error:
                errors.append((text, error))
            else:
                manifest[text] = name
            if i % 100 == 0:
                checkpoint()
                print(f"{i}/{len(texts)} errors={len(errors)}", flush=True)
    checkpoint()
    print(f"Completed {len(texts) - len(errors)}/{len(texts)}; errors={len(errors)}", flush=True)
    for text, error in errors[:20]:
        print(repr(text), error, flush=True)
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
