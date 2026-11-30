import { Link } from 'react-router-dom'

export function ApexBrand({ className }: { className?: string }) {
  return <Link className={`apex-brand ${className ?? ''}`} to="/" aria-label="F1LAB race library">
    <span className="apex-mark" aria-hidden="true" />
    <span>F1LAB</span><span className="apex-brand-edition">APEX</span>
  </Link>
}
