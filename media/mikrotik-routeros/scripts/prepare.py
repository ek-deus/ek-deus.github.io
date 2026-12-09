"""Generate subtitle files and publication notes from the editorial timeline."""
import json
import subprocess
import textwrap
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "out"


def format_time(seconds, srt=False):
    millis = round(seconds * 1000)
    minutes, millis = divmod(millis, 60000)
    secs, millis = divmod(millis, 1000)
    if srt:
        return f"{minutes // 60:02}:{minutes % 60:02}:{secs:02},{millis:03}"
    return f"{minutes:02}:{secs:02}"


def write_episode(episode, kind, timing, fps, number):
    stem = f'{number:02}-{episode["id"]}-{kind}'
    title = episode["title" if kind == "main" else "shortTitle"]
    instructions = [
        f"# {title}", "",
        f"**Описание для YouTube.** {episode[kind][0]['takeaway']} "
        + "Команды, схема стенда и критерии проверки в статье.", "",
        f"Статья — https://ek-deus.github.io/blog/mikrotik-routeros-{episode['article']}/",
        "", "#MikroTik #RouterOS" + (" #Shorts" if kind == "short" else ""),
        "", "## Таймкоды и сценарий", "",
    ]
    srt = []
    offset = 0
    for scene, times in zip(episode[kind], timing, strict=True):
        instructions.extend([f"### {format_time(offset / fps)} · {scene['title']}", "",
                             " ".join(cue[2] for cue in times["cues"]), ""])
        if scene.get("code"):
            instructions.extend(["```routeros", scene["code"], "```", ""])
        for start, end, cue in times["cues"]:
            lines = textwrap.wrap(cue, width=43, break_long_words=False, break_on_hyphens=False)
            parts = ["\n".join(lines[i:i + 2]) for i in range(0, len(lines), 2)]
            length = sum(map(len, parts))
            position = start
            for part in parts:
                boundary = position + (end - start) * len(part) / length
                srt.append(
                    f"{len(srt) + 1}\n{format_time(offset / fps + position, True)} --> "
                    f"{format_time(offset / fps + boundary, True)}\n{part}\n"
                )
                position = boundary
        offset += times["frames"]
    (OUT / f"{stem}.srt").write_text("\n".join(srt), encoding="utf-8")
    (OUT / f"{stem}.md").write_text("\n".join(instructions), encoding="utf-8")
    print(f"{stem} {format_time(offset / fps)}", flush=True)


def main():
    OUT.mkdir(exist_ok=True)
    manifest = subprocess.check_output(
        ["node", "--input-type=module", "-e",
         "import {episodes,fps} from './src/episodes.mjs'; console.log(JSON.stringify({episodes,fps}));"],
        cwd=ROOT, text=True,
    )
    data = json.loads(manifest)
    timeline = json.loads((ROOT / "src/timing.json").read_text(encoding="utf-8"))
    for number, episode in enumerate(data["episodes"], start=1):
        for kind in ("main", "short"):
            write_episode(episode, kind, timeline[f'{episode["id"]}-{kind}'], data["fps"], number)


if __name__ == "__main__":
    main()
