// The built-in header banner: the owner's name and email on a plain strip.
export default function BuiltInBanner({ name, email, className = '' }) {
  if (!name) return null
  return (
    <div
      className={`flex h-[76px] w-full leading-normal max-w-[1024px] items-center justify-between gap-4 px-6 ${className}`}
      data-testid="builtin-banner"
    >
      <span className="font-display text-2xl font-light tracking-tight text-zinc-900 truncate">{name}</span>
      {email && (
        <a href={`mailto:${email}`} className="font-body text-sm text-zinc-600 hover:text-zinc-900 truncate">
          {email}
        </a>
      )}
    </div>
  )
}
