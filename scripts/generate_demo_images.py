"""Generates illustrated demo car images (side view) for seed data.
Run: python generate_demo_images.py <output_dir>
The client replaces these with real photos from the admin panel."""
import sys, os, math, random
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1200, 750
out = sys.argv[1] if len(sys.argv) > 1 else "demo_images"
os.makedirs(out, exist_ok=True)

SCENES = [  # (sky top, sky bottom, ground)
    ((235, 242, 250), (205, 220, 238), (196, 199, 204)),
    ((255, 236, 214), (246, 205, 172), (180, 170, 160)),
    ((226, 238, 230), (190, 214, 198), (150, 164, 150)),
]

def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))
def shade(c, f): return tuple(max(0, min(255, int(v * f))) for v in c)

def background(scene):
    top, bottom, ground = scene
    img = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(img)
    horizon = int(H * 0.68)
    for y in range(horizon):
        d.line([(0, y), (W, y)], fill=lerp(top, bottom, y / horizon))
    for y in range(horizon, H):
        d.line([(0, y), (W, y)], fill=lerp(ground, shade(ground, 0.8), (y - horizon) / (H - horizon)))
    # soft skyline blocks
    rnd = random.Random(sum(top))
    x = 0
    while x < W:
        bw, bh = rnd.randint(60, 140), rnd.randint(60, 200)
        d.rectangle([x, horizon - bh, x + bw, horizon], fill=shade(bottom, 0.9))
        x += bw + rnd.randint(4, 30)
    # road stripe
    d.rectangle([0, horizon + 70, W, horizon + 78], fill=shade(ground, 1.15))
    return img

def car(img, color, style, flip=False):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    base = int(H * 0.68) + 40          # wheel bottom line
    x0, x1 = 170, 1030
    wheel_r = 78 if style == "jeep" else 70 if style in ("suv", "muv", "boxy") else 62
    body_top = base - (225 if style in ("suv", "muv", "boxy", "jeep") else 190 if style == "tallhatch" else 175)
    sill = base - wheel_r + 10

    # shadow
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse([x0 - 10, base - 18, x1 + 10, base + 22], fill=(0, 0, 0, 110))
    layer.alpha_composite(sh.filter(ImageFilter.GaussianBlur(14)))

    dark, light = shade(color, 0.7), shade(color, 1.25)
    # lower body
    body = [(x0, sill), (x0 + 5, body_top + 60), (x0 + 60, body_top + 30), (x1 - 40, body_top + 35),
            (x1, body_top + 70), (x1 + 8, sill - 10), (x1 - 10, sill)]
    d.polygon(body, fill=color)
    # cabin shapes per body style
    if style == "hatch":
        cabin = [(x0 + 150, body_top + 32), (x0 + 290, body_top - 70), (x1 - 250, body_top - 75),
                 (x1 - 70, body_top + 38)]
    elif style == "sedan":
        cabin = [(x0 + 200, body_top + 32), (x0 + 330, body_top - 70), (x1 - 330, body_top - 72),
                 (x1 - 170, body_top + 35)]
    elif style == "suv":
        cabin = [(x0 + 160, body_top + 32), (x0 + 260, body_top - 85), (x1 - 150, body_top - 88),
                 (x1 - 60, body_top + 38)]
    elif style == "boxy":   # Bolero-style upright SUV
        cabin = [(x0 + 130, body_top + 32), (x0 + 175, body_top - 95), (x1 - 55, body_top - 95),
                 (x1 - 40, body_top + 38)]
    elif style == "jeep":   # Thar-style short 4x4
        cabin = [(x0 + 230, body_top + 32), (x0 + 255, body_top - 92), (x1 - 70, body_top - 92),
                 (x1 - 70, body_top + 38)]
    elif style == "tallhatch":  # Santro-style tall-boy
        cabin = [(x0 + 140, body_top + 32), (x0 + 250, body_top - 88), (x1 - 230, body_top - 90),
                 (x1 - 60, body_top + 38)]
    else:  # muv
        cabin = [(x0 + 170, body_top + 32), (x0 + 300, body_top - 90), (x1 - 80, body_top - 92),
                 (x1 - 35, body_top + 40)]
    d.polygon(cabin, fill=color)
    # windows
    glass = (52, 66, 84)
    gx0, gy = cabin[0][0] + 30, cabin[0][1] - 6
    win = [(gx0, gy), (cabin[1][0] + 18, cabin[1][1] + 16), (cabin[2][0] - 12, cabin[2][1] + 16),
           (cabin[3][0] - 34, gy)]
    d.polygon(win, fill=glass)
    pillar_x = (win[1][0] + win[2][0]) // 2
    d.rectangle([pillar_x - 7, win[1][1], pillar_x + 7, gy], fill=dark)
    if style == "muv":
        p2 = pillar_x + (win[2][0] - pillar_x) // 2 + 20
        d.rectangle([p2 - 6, win[2][1], p2 + 6, gy], fill=dark)
    # glass highlight
    d.polygon([(win[1][0] + 40, win[1][1] + 6), (win[1][0] + 80, win[1][1] + 6), (gx0 + 70, gy - 6), (gx0 + 30, gy - 6)],
              fill=(110, 128, 150))
    # body highlight & character line
    d.line([(x0 + 40, body_top + 75), (x1 - 20, body_top + 80)], fill=light, width=5)
    d.line([(x0 + 30, sill - 30), (x1 - 15, sill - 32)], fill=dark, width=3)
    # doors
    for dx in (pillar_x - 4, pillar_x + (190 if style != "hatch" else 150)):
        if dx < x1 - 120:
            d.line([(dx, gy + 4), (dx - 6, sill - 6)], fill=dark, width=3)
    d.rectangle([pillar_x - 110, gy + 34, pillar_x - 70, gy + 42], fill=dark)
    d.rectangle([pillar_x + 60, gy + 34, pillar_x + 100, gy + 42], fill=dark)
    # lights & bumpers
    d.polygon([(x1 - 30, body_top + 58), (x1 + 4, body_top + 75), (x1 + 4, body_top + 95), (x1 - 40, body_top + 82)],
              fill=(255, 240, 200))
    d.polygon([(x0 + 4, body_top + 66), (x0 + 30, body_top + 58), (x0 + 34, body_top + 90), (x0 + 3, body_top + 92)],
              fill=(200, 30, 40))
    d.rectangle([x0 - 6, sill - 22, x0 + 60, sill - 4], fill=(40, 40, 44))
    d.rectangle([x1 - 60, sill - 24, x1 + 12, sill - 6], fill=(40, 40, 44))
    # mirror
    d.polygon([(cabin[3][0] - 50, gy - 2), (cabin[3][0] - 20, gy - 10), (cabin[3][0] - 18, gy + 14),
               (cabin[3][0] - 48, gy + 12)], fill=dark)
    # wheels
    for cx in (x0 + 175, x1 - 185):
        cy = base - wheel_r
        d.ellipse([cx - wheel_r - 14, cy - wheel_r - 14, cx + wheel_r + 14, cy + wheel_r + 10], fill=shade(color, 0.45))
        d.ellipse([cx - wheel_r, cy - wheel_r, cx + wheel_r, cy + wheel_r], fill=(28, 28, 30))
        rr = int(wheel_r * 0.62)
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=(185, 188, 194))
        for k in range(5):
            a = k * 2 * math.pi / 5
            d.line([(cx, cy), (cx + rr * 0.9 * math.cos(a), cy + rr * 0.9 * math.sin(a))], fill=(120, 124, 130), width=10)
        d.ellipse([cx - 14, cy - 14, cx + 14, cy + 14], fill=(90, 92, 98))
    if flip:
        layer = layer.transpose(Image.FLIP_LEFT_RIGHT)
    img.paste(layer, (0, 0), layer)
    return img

CARS = [
    ("swift",   (205, 32, 44),   "hatch"),
    ("dzire",   (150, 152, 158), "sedan"),
    ("santro",  (235, 235, 238), "tallhatch"),
    ("i20",     (30, 46, 90),    "hatch"),
    ("creta",   (24, 24, 26),    "suv"),
    ("bolero",  (245, 245, 245), "boxy"),
    ("thar",    (150, 30, 30),   "jeep"),
    ("scorpio", (110, 78, 50),   "suv"),
    ("innova",  (200, 200, 205), "muv"),
    ("ertiga",  (40, 90, 140),   "muv"),
]

for slug, color, style in CARS:
    for i, scene in enumerate(SCENES[:2]):
        dest = os.path.join(out, f"{slug}_{i + 1}.jpg")
        if os.path.exists(dest) and not os.environ.get("OVERWRITE"):
            continue
        img = car(background(scene if i == 0 else SCENES[(CARS.index((slug, color, style)) + 1) % 3]),
                  color, style, flip=(i == 1))
        img.save(dest, quality=86, optimize=True)
print("done")
