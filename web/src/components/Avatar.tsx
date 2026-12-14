const PALETTE = [
  'linear-gradient(135deg,#6366f1,#8b5cf6)',
  'linear-gradient(135deg,#0ea5e9,#6366f1)',
  'linear-gradient(135deg,#ec4899,#f43f5e)',
  'linear-gradient(135deg,#f59e0b,#ef4444)',
  'linear-gradient(135deg,#10b981,#0ea5e9)',
  'linear-gradient(135deg,#8b5cf6,#ec4899)',
];

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).map((p) => p[0]).join('').slice(0, 2).toUpperCase();

/** The same person always gets the same colour. */
function colourFor(id: string) {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

interface Props {
  user: { id: string; name: string } | null;
  size?: 'sm' | 'md';
}

export function Avatar({ user, size = 'md' }: Props) {
  const cls = `avatar${size === 'sm' ? ' avatar-sm' : ''}`;
  if (!user) {
    return <span className={`${cls} avatar-empty`} title="Unassigned">?</span>;
  }
  return (
    <span className={cls} style={{ background: colourFor(user.id) }} title={user.name}>
      {initials(user.name)}
    </span>
  );
}
