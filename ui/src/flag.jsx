import { useState } from 'react'

export const regions = new Intl.DisplayNames(['ru'], { type: 'region', style: 'short' })
export const flagCodes = new Set(__FLAG_CODES__)

export function Flag({ code, fallback }) {
  const [failed, setFailed] = useState(null)
  if (!flagCodes.has(code) || failed === code) return fallback
  const name = regions.of(code)
  return (
    <img
      className="px-country"
      src={'/flags/4x3/' + code.toLowerCase() + '.svg?v=' + __FLAG_VERSION__}
      alt={name}
      title={name}
      width="18"
      height="13"
      onError={() => setFailed(code)}
    />
  )
}
