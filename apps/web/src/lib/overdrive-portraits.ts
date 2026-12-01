import entries from '@/assets/overdrive-portraits.json'

export type DriverPortrait = {
  src: string
  author: string
  source: string
  license: string
  licenseUrl: string
  caption: string
  modifications: string
}

export const driverPortraits: Partial<Record<string, DriverPortrait>> = entries
