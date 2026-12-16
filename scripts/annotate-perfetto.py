#!/usr/bin/env python3
"""Crop Perfetto UI screenshots to the evidence and stamp numbered callouts.

Usage:
  python scripts/annotate-perfetto.py --dir <images目录>
"""
from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

CORAL = (232, 93, 76)
NAVY = (18, 28, 44)
INK = (247, 250, 252)
LINE = (232, 93, 76)

FONT_CANDIDATES = [
    Path(r"C:\Windows\Fonts\msyhbd.ttc"),
    Path(r"C:\Windows\Fonts\msyh.ttc"),
    Path(r"C:\Windows\Fonts\msyhbd.ttf"),
    Path("/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc"),
]


def font(size: int) -> ImageFont.FreeTypeFont:
    for p in FONT_CANDIDATES:
        if p.exists():
            try:
                return ImageFont.truetype(str(p), size, index=0)
            except OSError:
                continue
    return ImageFont.load_default()


def rounded_label(draw: ImageDraw.ImageDraw, xy: tuple[int, int], text: str, fnt, fill=NAVY):
    x, y = xy
    pad_x, pad_y = 10, 6
    bbox = draw.textbbox((0, 0), text, font=fnt)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    rect = (x, y, x + tw + pad_x * 2, y + th + pad_y * 2)
    draw.rounded_rectangle(rect, radius=8, fill=fill)
    draw.text((x + pad_x, y + pad_y - 1), text, font=fnt, fill=INK)
    return rect


def badge(draw: ImageDraw.ImageDraw, cxy: tuple[int, int], n: int, fnt):
    x, y = cxy
    r = 14
    draw.ellipse((x - r - 2, y - r - 2, x + r + 2, y + r + 2), fill=(255, 255, 255))
    draw.ellipse((x - r, y - r, x + r, y + r), fill=CORAL)
    label = str(n)
    bbox = draw.textbbox((0, 0), label, font=fnt)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.text((x - tw / 2, y - th / 2 - 1), label, font=fnt, fill=INK)


def frame(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], width=3):
    draw.rounded_rectangle(box, radius=6, outline=CORAL, width=width)


def footer_height(width: int, legends: list[str], f_leg) -> int:
    if not legends:
        return 0
    probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
    x, rows = 16, 1
    for text in legends:
        tw = probe.textbbox((0, 0), text, font=f_leg)[2]
        need = 48 + tw + 18
        if x + need > width - 12:
            rows += 1
            x = 16
        x += need
    return 20 + rows * 36


def paint_marks(draw: ImageDraw.ImageDraw, marks: list, f_badge) -> None:
    for m in marks:
        if m[0] == "box":
            frame(draw, m[1:])
        elif m[0] == "badge":
            _, n, x, y_ = m
            badge(draw, (x, y_), n, f_badge)
        elif m[0] == "label":
            _, x, y_, text = m
            rounded_label(draw, (x, y_), text, font(15))


def paint_footer(draw: ImageDraw.ImageDraw, width: int, fy: int, height: int, legends: list[str], f_badge, f_leg) -> None:
    draw.rectangle((0, fy, width, height), fill=NAVY)
    x, y = 16, fy + 10
    for i, text in enumerate(legends, 1):
        tw = draw.textbbox((0, 0), text, font=f_leg)[2]
        need = 48 + tw + 18
        if x + need > width - 12:
            x = 16
            y += 36
        badge(draw, (x + 12, y + 12), i, f_badge)
        draw.text((x + 30, y + 2), text, font=f_leg, fill=INK)
        x += need


def compose_strips(strips: list[tuple[str, Image.Image]], marks: list, legends: list[str]) -> Image.Image:
    gap = 8
    f_badge = font(16)
    f_leg = font(18)
    width = max(im.width for _, im in strips)
    footer_h = footer_height(width, legends, f_leg)
    height = sum(im.height for _, im in strips) + gap * (len(strips) - 1) + footer_h
    canvas = Image.new("RGB", (width, height), (245, 246, 247))
    y = 0
    for _, im in strips:
        canvas.paste(im, (0, y))
        y += im.height + gap
    draw = ImageDraw.Draw(canvas)
    paint_marks(draw, marks, f_badge)
    if legends:
        paint_footer(draw, width, height - footer_h, height, legends, f_badge, f_leg)
    return canvas


def compose(src: Image.Image, parts: list[tuple[str, tuple[int, int, int, int]]], marks: list, legends: list[str]) -> Image.Image:
    """parts: (kind, crop box in src coords). kinds: search|timeline|details"""
    strips = [(kind, src.crop(box)) for kind, box in parts]
    return compose_strips(strips, marks, legends)


def jobs_for(imgdir: Path) -> list[dict]:
    # Original screenshots are 1662x898. Sidebar ends ~x=228.
    return [
        {
            "file": "perfetto-storm.png",
            "parts": [
                ("search", (320, 4, 1180, 50)),
                ("timeline", (228, 70, 1662, 528)),
                ("details", (228, 538, 1020, 700)),
            ],
            "marks": lambda o: [
                ("box", 8, o["search"] + 4, 860, o["search"] + 42),
                ("badge", 1, 30, o["search"] + 24),
                ("box", 8, o["timeline"] + 8, 420, o["timeline"] + 210),
                ("badge", 2, 36, o["timeline"] + 40),
                ("box", 8, o["timeline"] + 250, 1420, o["timeline"] + 430),
                ("badge", 3, 36, o["timeline"] + 300),
            ],
            "legends": ["搜索 132 次同名切片", "多个接收进程并排", "onNotificationPosted::server"],
        },
        {
            "file": "perfetto-spam.png",
            "parts": [
                ("search", (320, 4, 1280, 50)),
                ("timeline", (228, 220, 1662, 528)),
                ("details", (228, 538, 980, 700)),
            ],
            "marks": lambda o: [
                ("box", 8, o["search"] + 4, 920, o["search"] + 42),
                ("badge", 1, 30, o["search"] + 24),
                ("box", 8, o["timeline"] + 200, 1400, o["timeline"] + 290),
                ("badge", 2, 36, o["timeline"] + 230),
            ],
            "legends": ["1019 次 getRunningAppProcesses", "system_server 的 binder 线程在执行"],
        },
        {
            "file": "perfetto-flow.png",
            "parts": [
                ("timeline", (228, 70, 1662, 540)),
                ("details", (228, 535, 1100, 805)),
            ],
            "marks": lambda o: [
                ("box", 200, o["timeline"] + 18, 1310, o["timeline"] + 175),
                ("badge", 1, 220, o["timeline"] + 48),
                ("box", 8, o["details"] + 178, 520, o["details"] + 265),
                ("badge", 2, 30, o["details"] + 198),
            ],
            "legends": ["主线程 binder transaction 约 505ms", "99.91% Sleeping"],
        },
        {
            "file": "perfetto-sync.png",
            "parts": [
                ("timeline", (228, 70, 1662, 280)),
                ("details", (228, 538, 1100, 780)),
            ],
            "marks": lambda o: [
                ("box", 200, o["timeline"] + 80, 1280, o["timeline"] + 175),
                ("badge", 1, 220, o["timeline"] + 110),
                ("box", 8, o["details"] + 70, 520, o["details"] + 175),
                ("badge", 2, 30, o["details"] + 95),
            ],
            "legends": ["同步调用堵住主线程约 505ms", "Sleeping 99.91%，不是在算"],
        },
        {
            "file": "perfetto-lock.png",
            "parts": [
                ("timeline", (228, 70, 1662, 528)),
                ("details", (228, 538, 1020, 760)),
            ],
            "marks": lambda o: [
                ("box", 200, o["timeline"] + 40, 1380, o["timeline"] + 430),
                ("badge", 1, 220, o["timeline"] + 70),
                ("box", 8, o["details"] + 70, 480, o["details"] + 175),
                ("badge", 2, 30, o["details"] + 95),
            ],
            "legends": ["多条 binder 线程卡在同一把锁", "约 1s，99.97% Sleeping（blockWithLock）"],
        },
        {
            "file": "perfetto-pool.png",
            "parts": [
                ("timeline", (228, 250, 1662, 528)),
            ],
            "marks": lambda o: [
                ("box", 8, o["timeline"] + 8, 260, o["timeline"] + 40),
                ("badge", 1, 30, o["timeline"] + 24),
                ("box", 520, o["timeline"] + 70, 980, o["timeline"] + 250),
                ("badge", 2, 540, o["timeline"] + 90),
            ],
            "legends": ["SleepyService 进程 :remote", "多条 binder:13028_* 同时 binder reply"],
        },
        {
            "file": "perfetto-cpu.png",
            "parts": [
                ("search", (228, 4, 1662, 56)),
                ("timeline", (228, 158, 1662, 382)),
                ("details", (228, 538, 868, 808)),
            ],
            "marks": lambda o: [
                ("box", 430, o["search"] + 2, 1020, o["search"] + 48),
                ("badge", 1, 448, o["search"] + 26),
                ("box", 8, o["timeline"] + 148, 1420, o["timeline"] + 192),
                ("badge", 2, 30, o["timeline"] + 170),
                ("box", 8, o["details"] + 185, 480, o["details"] + 265),
                ("badge", 3, 30, o["details"] + 210),
            ],
            "legends": ["SystemBomber 调度 1016 次", "占着 CPU 4", "单片 18μs，随后 Sleeping"],
        },
    ]


def rebuild_flow_from_crops(imgdir: Path, crops: Path) -> bool:
    """Original 1662×898 was overwritten; rebuild flow figure from unannotated strips."""
    tl = crops / "perfetto-flow-tl.png"
    det = crops / "perfetto-flow-det.png"
    if not (tl.exists() and det.exists()):
        return False
    timeline = Image.open(tl).convert("RGB")
    details = Image.open(det).convert("RGB").crop((0, 0, 872, 270))
    o = {"timeline": 0, "details": timeline.height + 8}
    marks = [
        ("box", 200, o["timeline"] + 18, 1310, o["timeline"] + 175),
        ("badge", 1, 220, o["timeline"] + 48),
        ("box", 8, o["details"] + 178, 520, o["details"] + 265),
        ("badge", 2, 30, o["details"] + 198),
    ]
    legends = ["主线程 binder transaction 约 505ms", "99.91% Sleeping"]
    out = compose_strips(
        [("timeline", timeline), ("details", details)],
        marks,
        legends,
    )
    dest = imgdir / "perfetto-flow.png"
    out.save(dest, "PNG", optimize=True)
    print("annotated", dest.name, out.size, "(from crops)")
    return True


def rebuild_cpu_from_crops(imgdir: Path, crops: Path) -> bool:
    """Original 1662×898 was overwritten; rebuild from unannotated crop strips."""
    top = crops / "perfetto-cpu-top.png"
    tl = crops / "perfetto-cpu-tl.png"
    det = crops / "perfetto-cpu-det.png"
    if not (top.exists() and tl.exists() and det.exists()):
        return False
    search = Image.open(top).convert("RGB")
    timeline = Image.open(tl).convert("RGB").crop((0, 88, 1434, 312))
    details = Image.open(det).convert("RGB").crop((0, 0, 640, 270))
    o = {
        "search": 0,
        "timeline": search.height + 8,
        "details": search.height + 8 + timeline.height + 8,
    }
    marks = [
        ("box", 430, o["search"] + 2, 1020, o["search"] + 48),
        ("badge", 1, 448, o["search"] + 26),
        ("box", 8, o["timeline"] + 148, 1420, o["timeline"] + 192),
        ("badge", 2, 30, o["timeline"] + 170),
        ("box", 8, o["details"] + 185, 480, o["details"] + 265),
        ("badge", 3, 30, o["details"] + 210),
    ]
    legends = ["SystemBomber 调度 1016 次", "占着 CPU 4", "单片 18μs，随后 Sleeping"]
    out = compose_strips(
        [("search", search), ("timeline", timeline), ("details", details)],
        marks,
        legends,
    )
    dest = imgdir / "perfetto-cpu.png"
    out.save(dest, "PNG", optimize=True)
    print("annotated", dest.name, out.size, "(from crops)")
    return True


def origins_from_parts(src: Image.Image, parts: list) -> dict[str, int]:
    y = 0
    gap = 8
    out = {}
    for kind, box in parts:
        out[kind] = y
        h = box[3] - box[1]
        y += h + gap
    return out


def load_source(src_path: Path) -> Image.Image | None:
    """Prefer *.raw.png so a second run does not annotate an already cropped figure."""
    raw_path = src_path.with_name(src_path.stem + ".raw.png")
    if raw_path.exists():
        return Image.open(raw_path).convert("RGB")
    src = Image.open(src_path).convert("RGB")
    if src.width >= 1500:
        src.save(raw_path, "PNG")
        return src
    print("skip already cropped", src_path.name, src.size)
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True, help="文章 images 目录")
    ap.add_argument("--only", help="只处理该文件名，如 perfetto-cpu.png")
    ap.add_argument("--crops", help="未标注的 search/timeline/details 切片目录（重建 CPU 用）")
    args = ap.parse_args()
    imgdir = Path(args.dir)
    if args.crops and (not args.only or args.only == "perfetto-cpu.png"):
        rebuild_cpu_from_crops(imgdir, Path(args.crops))
        if args.only == "perfetto-cpu.png":
            return
    if args.crops and (not args.only or args.only == "perfetto-flow.png"):
        rebuild_flow_from_crops(imgdir, Path(args.crops))
        if args.only == "perfetto-flow.png":
            return
    for job in jobs_for(imgdir):
        if args.only and job["file"] != args.only:
            continue
        src_path = imgdir / job["file"]
        if not src_path.exists():
            print("skip missing", job["file"])
            continue
        src = load_source(src_path)
        if src is None:
            continue
        o = origins_from_parts(src, job["parts"])
        marks = job["marks"](o)
        out = compose(src, job["parts"], marks, job["legends"])
        out.save(src_path, "PNG", optimize=True)
        print("annotated", job["file"], out.size)


if __name__ == "__main__":
    main()
