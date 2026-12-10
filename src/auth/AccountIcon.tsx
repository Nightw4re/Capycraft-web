const paths = {
  clerk: 'M8 3H4v10h4m2-7h4v8h-4M7 6h2m-2 4h2',
  capycraft: 'M3 13v-2a3 3 0 0 1 3-3h4a3 3 0 0 1 3 3v2Z M11 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  logout: 'M8 3H3v10h5m2-8 3 3-3 3m-4-3h7',
  general: 'M8 2v2m0 8v2M2 8h2m8 0h2M4 4l1 1m6 6 1 1m0-8-1 1m-6 6-1 1m8-4a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  check: 'm4 8 2.5 2.5L12 5',
  clock: 'M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0ZM8 4.5V8l2.5 1.5',
};

export function AccountIcon({ name }: { name: keyof typeof paths | 'minecraft' }) {
  return <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    {name === 'minecraft' ? <>
      <path d="M2 5 8 2l6 3v6l-6 3-6-3Z" fill="#795335" />
      <path d="m2 5 6-3 6 3-6 3Z" fill="#80aa45" />
      <path d="M2 5v2l2 1V7l2 1v1l2 1V8Zm6 3v2l3-1.5v-1l1-.5v1l2-1V5Z" fill="#567f31" />
    </> : <path d={paths[name]} fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round" />}
  </svg>;
}
