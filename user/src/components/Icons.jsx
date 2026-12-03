/** Small line-icon set for the customer site (stroke = currentColor). */
const P = {
  shield: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z M9 12l2 2 4-4',
  tag: 'M3 12V4h8l10 10-8 8L3 12z M7.5 7.5h.01',
  car: 'M5 17h14M6 17v2M18 17v2M4 13l2-6h12l2 6M4 13h16v4H4v-4z M7.5 15h.01M16.5 15h.01',
  clock: 'M12 7v5l3 2 M12 21a9 9 0 100-18 9 9 0 000 18z',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z',
  mail: 'M3 6h18v12H3V6z M3 7l9 6 9-6',
  pin: 'M12 21s7-6.2 7-12a7 7 0 10-14 0c0 5.8 7 12 7 12z M12 11.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  wallet: 'M3 7h18v12H3V7z M3 7l3-3h12v3 M16 13h2',
  doc: 'M6 3h9l4 4v14H6V3z M14 3v5h5 M9 13h7M9 17h5',
  key: 'M14 10a4 4 0 11-1.2-2.8L21 15v3h-3v-2h-2v-2h-2.2 M8 10h.01',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14z M20 20l-4-4',
  calendar: 'M4 6h16v15H4V6z M4 10h16 M8 3v4M16 3v4',
  check: 'M5 12l5 5L20 7',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  headset: 'M4 14v-2a8 8 0 0116 0v2 M4 14h3v5H4v-5z M17 14h3v5h-3v-5z',
  sparkle: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8z M4 21a8 8 0 0116 0',
  menu: 'M4 7h16M4 12h16M4 17h16',
  mobile: 'M7 3h10v18H7V3z M11 18h2',
  tablet: 'M5 3h14v18H5V3z M11 18h2',
  laptop: 'M5 5h14v10H5V5z M2 19h20l-2-4H4l-2 4z',
  robot: 'M6 9h12v9H6V9z M9 13h.01M15 13h.01 M12 9V5 M10 5h4 M3 12v3M21 12v3',
  download: 'M12 4v11 M7 10l5 5 5-5 M5 20h14',
};

export function Icon({ name, size = 20, stroke = 1.8, className = '' }) {
  return (
    <svg className={`ic ${className}`} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      {P[name].split(' M').map((d, i) => <path key={i} d={i ? 'M' + d : d} />)}
    </svg>
  );
}
