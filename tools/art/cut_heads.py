"""Cut head pictures out of photos for the crowd and the sky.

    python tools/art/cut_heads.py find            lists the faces found in art/photos/<who>/*
    python tools/art/cut_heads.py cut             writes assets/heads/<who><n>.png from the PICK table below

Needs opencv and rembg (the TRELLIS Python has both). The photos themselves stay out of the repo.
"""
import sys, os, glob
import numpy as np
import cv2
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
PHOTOS = os.path.join(ROOT, 'art', 'photos')
OUT = os.path.join(ROOT, 'assets', 'heads')

# who -> list of (file index in sorted order, face box x, y, w, h in pixels)
PICK = {
    'dan': [(0, 975, 735, 110, 125), (1, 548, 445, 55, 60), (2, 426, 235, 145, 145), (3, 1003, 553, 177, 177), (4, 762, 426, 201, 201), (5, 200, 150, 95, 110)],
    'me': [(0, 1039, 372, 124, 124), (1, 230, 560, 240, 300), (2, 494, 467, 172, 172), (3, 8, 219, 165, 165), (4, 543, 200, 156, 156), (5, 395, 23, 115, 115)],
}


def files(who):
    return sorted(glob.glob(os.path.join(PHOTOS, who, '*')))


def find():
    cas = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
    pro = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_profileface.xml')
    for who in ('dan', 'me'):
        for i, f in enumerate(files(who)):
            im = np.array(Image.open(f).convert('RGB'))
            g = cv2.cvtColor(im, cv2.COLOR_RGB2GRAY)
            m = max(40, min(g.shape) // 14)
            a = [tuple(int(v) for v in b) for b in cas.detectMultiScale(g, 1.08, 6, minSize=(m, m))]
            b = [tuple(int(v) for v in b) for b in pro.detectMultiScale(g, 1.08, 5, minSize=(m, m))]
            print(who, i, im.shape[1], im.shape[0], 'front', a, 'side', b)


def cut():
    from rembg import remove
    os.makedirs(OUT, exist_ok=True)
    S = 256
    for who, picks in PICK.items():
        fs = files(who)
        for n, (i, x, y, w, h) in enumerate(picks):
            im = Image.open(fs[i]).convert('RGB')
            # Head box: wider and taller than the face box, with room for hair above.
            cx, cy, r = x + w / 2, y + h * 0.42, max(w, h) * 0.95
            box = [int(cx - r), int(cy - r), int(cx + r), int(cy + r)]
            crop = im.crop(box).resize((S * 2, S * 2), Image.LANCZOS)
            rgba = np.array(remove(crop)).astype(np.float32)
            # Fade out below the chin and away from the head so shoulders and neighbours drop off.
            yy, xx = np.mgrid[0:S * 2, 0:S * 2] / (S * 2.0)
            d = np.sqrt(((xx - 0.5) / 0.40) ** 2 + ((yy - 0.47) / 0.47) ** 2)
            fade = np.clip((1.0 - d) / 0.10, 0, 1)
            rgba[..., 3] *= fade
            out = Image.fromarray(rgba.astype(np.uint8), 'RGBA').resize((S, S), Image.LANCZOS)
            out.save(os.path.join(OUT, f'{who}{n + 1}.png'))
            print('wrote', who, n + 1)


if __name__ == '__main__':
    (find if sys.argv[1:] == ['find'] else cut)()
