/** Single source of truth for product identity. Change names, slogan, colours or legal text here. */
export const brand = {
  name: 'RYKE',
  category: 'Trade Intelligence',
  fullName: 'RYKE Trade Intelligence',
  slogan: 'Every trade. Every decision. Measured.',
  owner: 'PeerLoom Ryke',
  ownership: 'Property of PeerLoom Ryke',
  copyright: 'Copyright © 2026. All rights reserved.',
  /** Support and privacy contact for every page and mailto link. */
  contactEmail: 'peerloomonline@gmail.com',
  legalUpdated: '18 December 2026',
  /** Emblem geometry on a 100×100 grid (original artwork); used by the UI, animations and PDF. */
  emblem: {
    frame: [[50, 8], [86, 29], [86, 71], [50, 92], [14, 71], [14, 29]] as [number, number][],
    glyph: [
      [[36, 70], [36, 30], [55, 30], [65, 40], [55, 51], [36, 51]],
      [[53, 51], [66, 70]],
    ] as [number, number][][],
  },
  colors: {
    accent: '#8b7cf6',
    accentStrong: '#5b47d6',
    positive: '#2fa772',
    negative: '#d65c66',
  },
} as const;
