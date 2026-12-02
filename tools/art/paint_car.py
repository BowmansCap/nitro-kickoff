"""Paints car concept pictures with the FLUX.2 [klein] 9B model already on this PC (nothing is downloaded).

    C:/Users/willi/flux-venv/Scripts/python.exe tools/art/paint_car.py [--seeds 11,22,33,44] [--name car]

Pictures go to art/concepts/<name>_<seed>.png. They are made for an image-to-3D model: one object, whole car in
frame, three-quarter view, plain white background, flat even light.
"""
import argparse
import os

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("HF_HUB_OFFLINE", "1")

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "art", "concepts")
MODEL = "black-forest-labs/FLUX.2-klein-9B"
MODEL_FILES = ["model_index.json", "scheduler/*", "text_encoder/*", "tokenizer/*", "transformer/*", "vae/*"]

PROMPT = (
    "Product render of one original stylised rocket-powered arena car for a video game, chunky toy-like proportions, "
    "low wide wedge body, short nose, small dark tinted cockpit canopy, big rear spoiler wing, two rocket thruster "
    "nozzles at the back, four large exposed off-road wheels with glowing rims, glossy teal paint with one white "
    "racing stripe and dark carbon trim, clean hard-surface design, no brand, no logos, no text, no numbers. "
    "Three-quarter front view from slightly above, the whole car fully inside the frame with empty margin around it, "
    "centred, isolated on a plain pure white background, soft even studio lighting, no cast shadow, no ground, "
    "sharp focus, high detail."
)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seeds", default="11,22,33,44")
    ap.add_argument("--name", default="car")
    ap.add_argument("--prompt", default=PROMPT)
    ap.add_argument("--steps", type=int, default=4)
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)

    import torch
    from diffusers import Flux2KleinPipeline
    from diffusers.hooks import apply_layerwise_casting
    from huggingface_hub import snapshot_download

    path = snapshot_download(MODEL, allow_patterns=MODEL_FILES)
    pipe = Flux2KleinPipeline.from_pretrained(path, torch_dtype=torch.bfloat16)
    pipe.transformer.enable_layerwise_casting(storage_dtype=torch.float8_e4m3fn, compute_dtype=torch.bfloat16)
    apply_layerwise_casting(pipe.text_encoder, storage_dtype=torch.float8_e4m3fn, compute_dtype=torch.bfloat16,
                            skip_modules_pattern=["embed", "norm", "lm_head"])
    pipe.enable_model_cpu_offload()
    for seed in [int(s) for s in args.seeds.split(",")]:
        img = pipe(prompt=args.prompt, width=1024, height=1024, guidance_scale=1.0, num_inference_steps=args.steps,
                   generator=torch.Generator("cpu").manual_seed(seed)).images[0]
        p = os.path.join(OUT, f"{args.name}_{seed}.png")
        img.save(p)
        print("saved", p, flush=True)


if __name__ == "__main__":
    main()
