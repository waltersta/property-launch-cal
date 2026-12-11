/** Guidance shown in admin — matches layout in SchedulePage + index.css */

export const BUILTIN_HEADER_PATH = '/header.png'

export const HERO_IMAGE_SPEC = {
  title: 'Photo guidelines',
  summary: 'The photo fills the full width behind the listing name. The app darkens it so the white text is easy to read.',
  specs: [
    'Size: at least 1920 × 1080 px. 2400 × 1350 px is best.',
    'Shape: landscape (wide). The app crops the photo to fit and keeps the center.',
    'Subject: the front of the house. Keep the main subject near the center.',
    'File: JPG, PNG or WebP, up to 20 MB. For an iPhone HEIC photo, export it as JPG first.',
  ],
}

export const HEADER_IMAGE_SPEC = {
  title: 'Header banner',
  summary: 'Site-wide strip above the hero on every transaction (logo or brand bar). Stored once for the whole app.',
  specs: [
    'Size: 1024 × 76 px (13.5∶1 wide banner). Use 2048 × 152 px for sharper results on large screens.',
    'Orientation: very wide horizontal strip — not a square or portrait photo.',
    'Format: PNG with transparency for logos, or JPG for a flat photo banner.',
    'Content: brokerage logo, team mark, or simple brand bar; avoid small text (it will not scale up).',
    `Built-in default: ${BUILTIN_HEADER_PATH} (static file in the app, not in the database).`,
    'Clearing the field and saving restores that default.',
  ],
}
