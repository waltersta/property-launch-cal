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
  title: 'Header guidelines',
  summary: 'The wide strip above the photo on every listing. One banner for the whole app.',
  specs: [
    'Size: 1024 × 76 px. 2048 × 152 px is sharper on large screens.',
    'Shape: a very wide strip, not a square or portrait image.',
    'File: PNG (a logo with a clear background) or JPG, up to 20 MB.',
    'Content: your logo or brand bar. Small text becomes hard to read.',
  ],
}
