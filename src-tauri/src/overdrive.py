"""DEAS Overdrive: the first sampling steps run on a smaller canvas, then the latent grows (docs/PLAN.md UX-34).

Own implementation of the idea in arXiv 2605.18736 and 2612.12113: in the first steps fine detail is still below the
noise, so a small latent holds all there is. Its spectrum becomes the low band of the large latent's, the new band is
filled with noise. A small latent knows less than a large one at the same sigma, so sampling goes on at the higher sigma
it is worth. Without that the picture gets contours, petals and threads. The sound of an audio-video latent shares the
schedule and is taken to that sigma with its own estimate.
"""
import math

import torch


def dct_matrix(n):
    k = torch.arange(n, dtype=torch.float64)
    m = torch.cos(math.pi * (2 * k + 1)[None] * k[:, None] / (2 * n)) * math.sqrt(2 / n)
    m[0] /= math.sqrt(2)
    return m


def spectrum(x, inverse=False):
    """Orthonormal DCT over the last two dimensions."""
    h, w = (dct_matrix(n) for n in x.shape[-2:])
    return h.T @ x @ w if inverse else h @ x @ w.T


def matching_sigma(sigma, small, large):
    scale = math.sqrt(math.prod(small) / math.prod(large))
    return sigma / (scale * (1 - sigma) + sigma)


def grow(sample, clean, sigma, at, size, seed):
    """`sample` is the sampler's output, x / (1 - sigma), and `clean` its last estimate; returns x / (1 - at) at `size`."""
    sample, clean = sample.to("cpu", torch.float64), clean.to("cpu", torch.float64)
    h, w = sample.shape[-2:]
    height, width = size
    noise = spectrum(torch.randn((*sample.shape[:-2], height, width), generator=torch.Generator().manual_seed(seed), dtype=torch.float64))
    noise[..., :h, :w] = spectrum((1 - sigma) / sigma * (sample - clean))
    large = torch.zeros_like(noise)
    large[..., :h, :w] = spectrum(clean) * math.sqrt(height * width / (h * w))
    return spectrum(large + at / (1 - at) * noise, True).float()


class OverdriveGrow:
    """Between the two samplers: `sample`/`clean` of the small one, the untouched latent of the large one."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"sample": ("LATENT",), "clean": ("LATENT",), "target": ("LATENT",),
                             "sigmas": ("SIGMAS",), "rest": ("SIGMAS",),
                             "seed": ("INT", {"default": 0, "min": 0, "max": 2**53 - 1})}}

    RETURN_TYPES = ("LATENT", "SIGMAS")
    FUNCTION = "run"
    CATEGORY = "DEAS/internal"

    def run(self, sample, clean, target, sigmas, rest, seed):
        a, b, t = (latent["samples"] for latent in (sample, clean, target))
        nested = getattr(a, "is_nested", False)
        a, b, t = (x.unbind() if nested else [x] for x in (a, b, t))
        sigma = float(sigmas[-1])
        size = tuple(t[0].shape[-2:])
        at = matching_sigma(sigma, a[0].shape[-2:], size)
        out = [grow(a[0], b[0], sigma, at, size, seed)]
        out += [(y + at / (1 - at) * (1 - sigma) / sigma * (x - y)).float() for x, y in zip(a[1:], b[1:])]
        rest = rest.clone()
        rest[0] = at
        print(f"[DEAS Overdrive] {tuple(a[0].shape[-2:])} -> {size} after {len(sigmas) - 1} steps, sigma {sigma:.4f} -> {at:.4f}", flush=True)
        if nested:
            from comfy.nested_tensor import NestedTensor
            return ({**target, "samples": NestedTensor(out)}, rest)
        return ({**target, "samples": out[0]}, rest)


NODE_CLASS_MAPPINGS = {"DEAS_OverdriveGrow": OverdriveGrow}
NODE_DISPLAY_NAME_MAPPINGS = {"DEAS_OverdriveGrow": "DEAS Overdrive Grow"}
