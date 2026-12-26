"""CPU-only tests of the Overdrive node: `python test_overdrive.py`."""
import math
import unittest

import torch

from overdrive import OverdriveGrow, grow, matching_sigma, spectrum

SMALL, LARGE = (32, 56), (48, 84)


class GrowTests(unittest.TestCase):
    def test_spectrum_is_orthonormal(self):
        x = torch.randn(2, *SMALL, dtype=torch.float64)
        self.assertLess(float((spectrum(spectrum(x), True) - x).abs().max()), 1e-10)

    def test_equals_the_published_expansion(self):
        # Put the small spectrum into the large one, fill with sigma * noise, scale by the time shift.
        sigma = .9434
        clean, noise = torch.randn(1, 2, 3, *SMALL).double(), torch.randn(1, 2, 3, *SMALL).double()
        x = (1 - sigma) * clean + sigma * noise
        at = matching_sigma(sigma, SMALL, LARGE)
        self.assertAlmostEqual(at, sigma / (2 / 3 * (1 - sigma) + sigma))
        bands = spectrum(torch.randn(1, 2, 3, *LARGE, generator=torch.Generator().manual_seed(5), dtype=torch.float64)) * sigma
        bands[..., :SMALL[0], :SMALL[1]] = spectrum(x)
        ours = grow(x / (1 - sigma), clean, sigma, at, LARGE, 5).double() * (1 - at)
        self.assertLess(float((spectrum(bands, True) * at / sigma - ours).abs().max()), 1e-5)

    def test_picture_and_noise_strength(self):
        sigma = .95
        ramp = torch.linspace(0, 1, SMALL[1]).double().expand(1, 24, 3, *SMALL)
        at = matching_sigma(sigma, SMALL, LARGE)
        x = grow(ramp + sigma / (1 - sigma) * torch.randn(1, 24, 3, *SMALL).double(), ramp, sigma, at, LARGE, 1).double() * (1 - at)
        noise = (x - (1 - at) * torch.linspace(0, 1, LARGE[1]).double()) / at
        self.assertAlmostEqual(float(noise.std()), 1, delta=.02)
        self.assertAlmostEqual(float(noise.mean()), 0, delta=.02)

    def test_node_keeps_the_target_and_starts_the_rest_higher(self):
        sigmas = torch.tensor([1., .9863, .9434])
        rest = torch.tensor([.9434, .5, 0.])
        target = {"samples": torch.zeros(1, 24, 3, *LARGE), "noise_mask": "kept"}
        small = {"samples": torch.randn(1, 24, 3, *SMALL)}
        latent, after = OverdriveGrow().run(small, small, target, sigmas, rest, 3)
        self.assertEqual(latent["samples"].shape, target["samples"].shape)
        self.assertEqual(latent["noise_mask"], "kept")
        self.assertGreater(float(after[0]), .9434)
        self.assertEqual([round(float(v), 4) for v in after[1:]], [.5, 0.])
        self.assertAlmostEqual(float(rest[0]), .9434, places=4)

    def test_sound_moves_along_its_own_estimate(self):
        class Nested(list):
            is_nested = True

            def unbind(self):
                return list(self)
        import sys
        import types
        module = types.ModuleType("comfy.nested_tensor")
        module.NestedTensor = Nested
        previous = {k: sys.modules.get(k) for k in ("comfy", "comfy.nested_tensor")}
        sys.modules.update({"comfy": types.ModuleType("comfy"), "comfy.nested_tensor": module})
        try:
            sigma = .9434
            sound, noise = torch.randn(1, 32, 2, 9).double(), torch.randn(1, 32, 2, 9).double()
            video = torch.randn(1, 24, 3, *SMALL)
            sample = {"samples": Nested([video, sound + sigma / (1 - sigma) * noise])}
            clean = {"samples": Nested([video, sound])}
            target = {"samples": Nested([torch.zeros(1, 24, 3, *LARGE), torch.zeros(1, 32, 2, 9)])}
            latent, after = OverdriveGrow().run(sample, clean, target, torch.tensor([1., sigma]), torch.tensor([sigma, 0.]), 1)
            at = matching_sigma(sigma, SMALL, LARGE)
            wanted = sound + at / (1 - at) * noise
            self.assertLess(float((latent["samples"][1].double() - wanted).abs().max()), 1e-3)
            self.assertTrue(math.isclose(float(after[0]), at, rel_tol=1e-6))
        finally:
            for name, module in previous.items():
                sys.modules.pop(name, None) if module is None else sys.modules.__setitem__(name, module)


if __name__ == "__main__":
    unittest.main()
