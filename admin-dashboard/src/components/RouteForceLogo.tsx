export function RouteForceLogo({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className="shrink-0"
    >
      <rect width="64" height="64" rx="16" fill="#18181B" />
      <circle cx="32" cy="32" r="20" stroke="#F59E0B" strokeWidth="3" />
      <path
        d="M35 17L23 34H32L29 47L41 30H32L35 17Z"
        fill="#F59E0B"
      />
    </svg>
  );
}
