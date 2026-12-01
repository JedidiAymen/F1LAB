export type RacePhoto = {
  image: string
  author: string
  source: string
  license: string
  licenseUrl: string
  caption: string
  position?: string
}

const commons = 'https://commons.wikimedia.org/wiki/File:'
const ccBy = { license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0' }

export const openingPhoto: RacePhoto = {
  image: '/overdrive/hero.webp',
  author: 'Eustace Bagge',
  source: commons + 'Max_Verstappen_2025_Italian_Grand_Prix_FP3.jpg',
  caption: 'Max Verstappen at Monza, 2025 practice',
  ...ccBy,
}

export const racePhotos: Partial<Record<string, RacePhoto>> = {
  'monza-2025': {
    image: '/overdrive/monza.webp',
    author: 'Eustace Bagge',
    source: commons + 'Lando_Norris_2025_Italian_Grand_Prix_qualifying.jpg',
    caption: 'Lando Norris at Monza, 2025 qualifying',
    ...ccBy,
  },
  'monaco-2023': {
    image: '/overdrive/monaco.webp',
    author: 'Gabriel Hutchinson Photography',
    source: commons + 'Monaco_F1_2023.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    caption: 'Monaco harbour during the 2023 Grand Prix',
    position: '50% 58%',
  },
  'brazil-2024': {
    image: '/overdrive/brazil.webp',
    author: 'Jonathan Borba',
    source: 'https://www.pexels.com/photo/rainy-formula-1-race-at-interlagos-circuit-29276547/',
    license: 'Pexels License',
    licenseUrl: 'https://www.pexels.com/license/',
    caption: 'Ferrari at Interlagos during the 2024 São Paulo Grand Prix',
    position: '50% 77%',
  },
}
