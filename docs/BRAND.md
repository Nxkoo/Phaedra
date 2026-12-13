# Phaedra · Switchfold

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../brand/lockup.svg">
  <img src="../brand/lockup-ink.svg" width="318" height="64" alt="Phaedra">
</picture>

Two turns frame one request. The gap through the middle is the route; the diamond is the packet at the gateway. The lowercase lettering repeats the terminal cuts in the folds, and the final dot echoes the packet. The symbol works without the word, a background card or animation.

## Assets

| Placement | On dark | On light |
| --- | --- | --- |
| Icon, compact navigation | [Mark](../brand/mark.svg) | [Ink mark](../brand/mark-ink.svg) |
| Site, documentation, announcements | [Signature](../brand/lockup.svg) | [Ink signature](../brand/lockup-ink.svg) |
| Browser tab | [Favicon](../brand/favicon.svg) | Same tile |

The files in `brand/` are standalone SVGs. They use paths, not fonts, scripts or external images. Embed the signature as an image; its lettering is artwork, not a replacement UI font. The product name in prose is **Phaedra**, without a trailing period.

## Geometry and use

- Mark: `0 0 32 32`, with two 180°-related folds and a center diamond occupying the middle eight units. At 16 CSS pixels the main bands are four pixels thick and the diamond spans four pixels. Use at least 16 px, preferably 24–32 px in navigation.
- Signature: `0 0 159 32`. Set one dimension and preserve the aspect ratio. Aim for 28–36 px high; below 24 px high, switch to the standalone mark. Allow clear space of one diamond (a quarter of the symbol height) around the artwork in compositions.
- Use paper `#f6f6f6` on ink `#101010` or the reverse (17.61:1). The favicon carries its own ink background so the cutouts remain legible on light tabs. Do not tint the diamond to indicate live traffic or service health. Use status text and a separate indicator.
- Keep system fonts in controls and monospace for IDs and technical values. Where a live text label is needed, use the symbol beside “Phaedra” rather than rebuilding the outlined lettering with a font.
- Give a standalone image the accessible name “Phaedra”. With an adjacent text label or named home link, use empty alt text or `aria-hidden="true"` on the mark so the name is read once.

## Keeping exports in sync

Use the first path in [mark.svg](../brand/mark.svg) as the source for the icon in each colorway, signature, favicon and any inline copy. The [gateway illustration](../website/assets/gateway.svg) applies a perspective transform only to the physical inlay; preserve the original coordinates in the source path. Its three plates represent the application-facing API, routing and providers, not real hardware or a live network diagram.

After a geometry change, inspect both colorways at 16, 24, 32 and 96 px on dark and light backgrounds. Check the diamond stays detached from each fold. Verify the compact header, browser tab and gateway illustration separately, with motion disabled as well as enabled.
