"""Turns one car picture into a textured 3D model (GLB) with TRELLIS. Run it with the TRELLIS package's own Python,
from that package's code folder:

    cd C:/Users/willi/trellis/code
    venv/Scripts/python.exe C:/Users/willi/rocket-soccer/tools/art/make3d.py <picture.png> <out.glb> [--seed 1]
        [--simplify 0.97] [--tex 1024]

--simplify is the share of triangles to throw away (0.97 keeps 3%). Models and packages are the ones the package
installed; the first run downloads the TRELLIS weights from Hugging Face.
"""
import argparse
import os
import sys

sys.path.append(os.getcwd())
os.environ['ATTN_BACKEND'] = 'xformers'
os.environ['SPCONV_ALGO'] = 'native'

ap = argparse.ArgumentParser()
ap.add_argument('image'); ap.add_argument('out')
ap.add_argument('--seed', type=int, default=1)
ap.add_argument('--simplify', type=float, default=0.97)
ap.add_argument('--tex', type=int, default=1024)
args = ap.parse_args()

import torch
from PIL import Image
from trellis.pipelines import TrellisImageTo3DPipeline
from trellis.utils import postprocessing_utils

pipeline = TrellisImageTo3DPipeline.from_pretrained("jetx/TRELLIS-image-large")
pipeline.to(torch.float16)
if "image_cond_model" in pipeline.models:
    pipeline.models['image_cond_model'].half()

image = Image.open(args.image)
outputs = pipeline.run(image, seed=args.seed, formats=['mesh', 'gaussian'])
mesh = outputs['mesh'][0]
print('raw mesh: vertices', mesh.vertices.shape[0], 'faces', mesh.faces.shape[0], flush=True)
glb = postprocessing_utils.to_glb(outputs['gaussian'][0], mesh, simplify=args.simplify, texture_size=args.tex)
os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
glb.export(args.out)
print('saved', args.out, 'faces', len(glb.faces), flush=True)
