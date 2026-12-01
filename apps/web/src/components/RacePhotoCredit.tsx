import type { RacePhoto } from '@/lib/overdrive-race-photos'

export function RacePhotoCredit({ photo, className }: { photo: RacePhoto; className: string }) {
  return <small className={className} title={photo.caption}>
    <a href={photo.source} aria-label={`${photo.caption}. Photograph by ${photo.author}`}>{photo.author}</a>
    {' · '}<a href={photo.licenseUrl}>{photo.license}</a>{' · cropped'}
  </small>
}
