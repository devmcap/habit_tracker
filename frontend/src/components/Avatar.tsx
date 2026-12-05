import { apiUrl, type User } from '../api'

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const words = parts.length > 1 ? [parts[0] ?? '', parts[parts.length - 1] ?? ''] : parts
  return words.map((w) => (w[0] ?? '').toUpperCase()).join('') || '?'
}

/** Round avatar: the uploaded picture, or the user's initials. `src` overrides it (previews). */
export function Avatar({
  user,
  size = 40,
  src,
}: {
  user: Pick<User, 'display_name' | 'avatar_url'>
  size?: number
  src?: string | null
}) {
  const image = src ?? (user.avatar_url ? apiUrl(user.avatar_url) : null)
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
      aria-hidden={image ? undefined : true}
    >
      {image ? <img src={image} alt="" width={size} height={size} /> : initials(user.display_name)}
    </span>
  )
}
