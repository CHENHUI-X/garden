"""Rebuild the small first-paint fonts with fonttools[woff]. No deploy-time dependencies."""

from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

FONTS = Path(__file__).resolve().parents[1] / "src/assets/fonts"
# Signed photograph, shortcut labels and the book's foreword stamp.
LABELS = {400: " CHENHUI关于翻开书册碎碎念友链留声机序", 700: " 0123456789"}


def build(weight, text):
    font = TTFont(FONTS / f"lxgw-975-yuan-{weight}.woff2", recalcTimestamp=False)
    cutter = subset.Subsetter()
    cutter.populate(text=text)
    cutter.subset(font)
    if set(map(chr, font.getBestCmap())) != set(text):
        raise ValueError(f"Missing glyphs in weight {weight}")

    # Preserve the original copyright and OFL records, rename the derived family.
    style = "Regular" if weight == 400 else "Bold"
    family = "CHENHUI Studio"
    names = {1: family, 2: style, 3: f"{family}-{style}", 4: f"{family} {style}",
             6: f"CHENHUIStudio-{style}", 16: family, 17: style}
    for record in font["name"].names:
        if record.nameID in names:
            record.string = names[record.nameID].encode(record.getEncoding())
    font.save(FONTS / f"studio-{weight}.woff2")
    print(weight, ", ".join(f"U+{code:04X}" for code in sorted(font.getBestCmap())))


if __name__ == "__main__":
    for weight, text in LABELS.items():
        build(weight, text)
