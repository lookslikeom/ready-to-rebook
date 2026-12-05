# One-minute demo

**Opening line:** “The kit came back. The cable didn’t. Watch the next booking.”

| Time | Show | Say |
|---|---|---|
| 0:00–0:10 | Charger, pouch, and empty cable slot | “The return desk needs to tell another operator that this kit is incomplete.” |
| 0:10–0:25 | **Run inspection**, missing cable, then **Reserve kit** | “The model saw two out of three parts. The booking contract rejected the reservation.” |
| 0:25–0:44 | Add the cable, or choose the complete sample. Inspect and press the same **Reserve kit** button. | “The new verdict reached the partner chain. The same reservation now succeeds.” |
| 0:44–1:00 | Show the callback trail and both results in **Activity** | “Here’s the inspection, the reaction on Reactive, and the callback that changed the destination contract.” |

Start with a fresh session. Put the return station and borrower desk side by side. An actual charger and cable are enough for a camera demo. For SlotNet, arrange the dark items left, center, and right as indicated on a pale, evenly lit background. Keep the whole kit in frame and leave a gap between parts.

If recording for a public-testnet submission, use the receipt links from the deployed testnet flow and keep the video under three minutes. Call out the execution mode so the viewer can tell local receipts from native Omni receipts.

## Fixture provenance

The two sample images are synthetic and are labeled as samples in the interface. They are fed through the real model and chain flow. They were created with Codex’s built-in image generation and packaged as WebP.

- `web/public/fixtures/complete.webp` · Use case: photorealistic-natural. Create one 3:2 landscape overhead photograph for an electronics equipment checkout app. Direct overhead (90 degree) simple product flat lay on a single uniform muted pale sage-green matte table. On the left third at x=18% a compact BLACK compact 65W GaN wall adapter, with two clearly visible silver American prongs facing down; in the center third at x=50% a tidy circular coil of dark graphite USB-C cable with two small silver-tipped ends; on the right third at x=81% one slim BLACK textured nylon zippered tech pouch with rounded corners, zipper closed, upright portrait orientation. The three components are all separated, all lie flat, are visually obvious, cover about 65 percent of image height and do not overlap. Large lateral margins, restrained editorial product photography, authentic details, gentle shadows. Only these exact three distinct objects, no extra props, no text overlays, no human, no logo, no numbers, no UI, no grid lines. Accurate photographic realism, intended to serve as a bounded sample inspection photo.
- `web/public/fixtures/missing.webp` · Precise object edit of this exact product inspection photograph. Remove only the coiled USB-C cable at the CENTER, both connector tips, and the small shadow cast by that cable. Reconstruct the same uniform pale sage-green workbench in its place with natural subtle photographic grain. Preserve the charger at left and black nylon pouch at right exactly, including their position, scale, lighting, orientation and shadows. Preserve the same 3:2 framing. Output must have a clearly empty center slot, exactly two other products, and no words, symbols, overlays or new objects.
