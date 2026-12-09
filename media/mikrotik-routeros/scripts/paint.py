"""Render still frames for the same scene data used by Remotion Studio."""
import json
import sys
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageColor, ImageDraw, ImageFont

SYSTEM_FONTS = Path("/System/Library/Fonts/Supplemental")
INK = "#f0f5fa"
MUTED = "#bfccd7"
MONO = "Courier New.ttf"
BOLD = "Arial Bold.ttf"
REGULAR = "Arial.ttf"


@lru_cache
def font(family, size):
    return ImageFont.truetype(str(SYSTEM_FONTS / family), size)


@lru_cache
def backdrop(width, height):
    """Keep the grid subtle beneath text and use a brighter top-right corner."""
    base = Image.new("RGB", (96, 96))
    pixels = []
    for y in range(96):
        for x in range(96):
            weight = max(0, 1 - (((95 - x) / 91) ** 2 + (y / 79) ** 2) ** 0.5)
            pixels.append(tuple(round(a + (b - a) * weight**1.6)
                                for a, b in zip((8, 18, 29), (24, 57, 66))))
    base.putdata(pixels)
    image = base.resize((width, height), Image.Resampling.BICUBIC)
    grid = ImageDraw.Draw(image, "RGBA")
    for x in range(0, width, 72):
        grid.line((x, 0, x, height), fill=(181, 210, 227, 22))
    for y in range(0, height, 72):
        grid.line((0, y, width, y), fill=(181, 210, 227, 22))
    return image


def wrap(text, face, width):
    lines = []
    line = ""
    for word in text.split():
        candidate = f"{line} {word}".strip()
        if line and face.getlength(candidate) > width:
            lines.append(line)
            line = word
        else:
            line = candidate
    if line:
        lines.append(line)
    return lines


def paragraph(text, family, size, width, max_lines):
    for candidate in range(size, size - 29, -2):
        face = font(family, candidate)
        lines = wrap(text, face, width)
        if len(lines) <= max_lines and all(face.getlength(line) <= width for line in lines):
            return face, lines
    raise ValueError(f"Text does not fit the available area: {text}")


def paint(job):
    width, height = job["size"]
    vertical = width < height
    image = backdrop(width, height).copy()
    canvas = ImageDraw.Draw(image)
    accent = ImageColor.getrgb(job["accent"])
    scene = job["scene"]
    left, right = (92, width - 154) if vertical else (114, width - 114)
    top, divider = (163, 294) if vertical else (87, 153)

    canvas.text((left, top), "MIKROTIK  /  ROUTEROS 7", fill=INK,
                font=font(BOLD, 34 if vertical else 30), anchor="lt")
    label = f'{job["number"]:02}  ·  {job["label"]}'
    canvas.text((left if vertical else right, top + (58 if vertical else 0)), label,
                fill=accent, font=font(BOLD, 34 if vertical else 30),
                anchor="lt" if vertical else "rt")
    canvas.line((left, divider, right, divider), fill="#5b7485", width=2)

    title_x, title_y = left, (410 if vertical else 0)
    title_w = right - left if vertical else 862
    title = job["title"] if job["index"] == 0 and not vertical else scene["title"]
    title_face, title_lines = paragraph(title, BOLD, 94 if vertical else 86,
                                        title_w, 3 if vertical else 3)
    detail_face, detail_lines = paragraph(scene["takeaway"], REGULAR, 52 if vertical else 43,
                                          title_w, 3 if vertical else 2)
    title_line = round(title_face.size * 1.07)
    detail_line = round(detail_face.size * 1.23)
    if not vertical:
        copy_height = title_line * len(title_lines) + 28 + detail_line * len(detail_lines)
        title_y = 460 - copy_height // 2
    for index, line in enumerate(title_lines):
        canvas.text((title_x, title_y + index * title_line), line, fill=INK, font=title_face, anchor="lt")
    detail_y = title_y + len(title_lines) * title_line + (39 if vertical else 28)
    for index, line in enumerate(detail_lines):
        canvas.text((title_x, detail_y + index * detail_line), line, fill=MUTED,
                    font=detail_face, anchor="lt")

    x = left if vertical else 1082
    y = 1018 if vertical else 268
    box, gap = (131, 28) if vertical else (118, 22)
    edge = y + (len(scene["flow"]) - 1) * (box + gap) + box // 2
    if detail_y + len(detail_lines) * detail_line >= y and vertical:
        raise ValueError(f"Text overlaps the flow diagram: {title}")
    canvas.line((x + 50, y + box // 2, x + 50, edge), fill="#7896a4", width=3)
    for step, label in enumerate(scene["flow"]):
        row_y = y + step * (box + gap)
        active = step == job["active"]
        canvas.rounded_rectangle((x, row_y, right, row_y + box), radius=18,
                                 fill=accent if active else "#112130",
                                 outline=accent if active else "#4a6576", width=2)
        dot_y = row_y + box // 2
        canvas.ellipse((x + 36, dot_y - 14, x + 64, dot_y + 14),
                       outline="#08121d" if active else "#a3b9c5", width=4)
        if active:
            canvas.ellipse((x + 43, dot_y - 7, x + 57, dot_y + 7), fill="#08121d")
        face, lines = paragraph(label, BOLD, 44 if vertical else 39, right - x - 130, 1)
        canvas.text((x + 95, dot_y), lines[0], fill="#08121d" if active else INK,
                    font=face, anchor="lm")

    if scene.get("code"):
        commands = scene["code"].splitlines()
        face = font(MONO, 36)
        if max(face.getlength(line) for line in commands) > right - left - 120:
            raise ValueError(f"Command is too wide: {scene['code']}")
        cmd_bottom = 926
        cmd_top = cmd_bottom - 40 - 46 * len(commands)
        canvas.rounded_rectangle((left, cmd_top, right, cmd_bottom), radius=14,
                                 fill="#08121f", outline="#6b8392", width=2)
        canvas.text((left + 31, cmd_top + 20), "›", fill=accent, font=font(BOLD, 36), anchor="lt")
        for index, command in enumerate(commands):
            canvas.text((left + 85, cmd_top + 20 + index * 46), command,
                        fill=accent, font=face, anchor="lt")

    footer_y = 1526 if vertical else 970
    canvas.line((left, footer_y, right, footer_y), fill="#607a8d", width=2)
    footer = "ek-deus.github.io" if vertical else "ek-deus.github.io  /  Практика RouterOS"
    canvas.text((left, footer_y + 27), footer, fill=MUTED, font=font(MONO, 30), anchor="lt")
    ticks = job["total"]
    for step in range(ticks):
        x = right - (ticks - step) * 53
        canvas.rounded_rectangle((x, footer_y + 39, x + 43, footer_y + 44), radius=3,
                                 fill=accent if step <= job["index"] else "#617988")
    image.save(job["output"], quality=93, subsampling=0)


if __name__ == "__main__":
    for item in json.loads(Path(sys.argv[1]).read_text()):
        paint(item)
