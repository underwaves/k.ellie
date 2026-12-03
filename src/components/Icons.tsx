// ไอคอนเส้นคมชัดสำหรับเมนู ตะกร้า ขั้นตอน และปุ่มต่างๆ
export type IconName =
  | 'home'
  | 'shop'
  | 'orders'
  | 'guide'
  | 'sun'
  | 'moon'
  | 'copy'
  | 'sparkle'
  | 'shield'
  | 'bolt'
  | 'upload'
  | 'check'
  | 'arrow'
  | 'cart'
  | 'plus'
  | 'minus'
  | 'trash';

export function NavIcon({ name }: { name: IconName }) {
  const props = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'home':
      return (
        <svg {...props}>
          <path d="M3 10.5L12 3l9 7.5" />
          <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
          <path d="M9.5 21v-6h5v6" />
        </svg>
      );
    case 'shop':
    case 'cart':
      return (
        <svg {...props}>
          <circle cx="9" cy="20" r="1.5" />
          <circle cx="17" cy="20" r="1.5" />
          <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.8a2 2 0 0 0 2-1.6L21 7H6.2" />
        </svg>
      );
    case 'orders':
      return (
        <svg {...props}>
          <path d="M7 3h10a2 2 0 0 1 2 2v16l-3.5-2-3.5 2-3.5-2L5 21V5a2 2 0 0 1 2-2z" />
          <path d="M9 8h6M9 12h6" />
        </svg>
      );
    case 'guide':
      return (
        <svg {...props}>
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22V5.5z" />
          <path d="M8 7h8M8 11h6" />
        </svg>
      );
    case 'sun':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </svg>
      );
    case 'moon':
      return (
        <svg {...props}>
          <path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.8 6.8 0 0 0 9.8 9.8z" />
        </svg>
      );
    case 'copy':
      return (
        <svg {...props} width={15} height={15}>
          <rect x="9" y="9" width="12" height="12" rx="2.5" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
      );
    case 'sparkle':
      return (
        <svg {...props} width={15} height={15}>
          <path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2L12 3z" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...props} width={16} height={16}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      );
    case 'bolt':
      return (
        <svg {...props} width={16} height={16}>
          <path d="M13 2L3 14h8l-1 8 10-12h-8l1-8z" />
        </svg>
      );
    case 'upload':
      return (
        <svg {...props} width={26} height={26}>
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        </svg>
      );
    case 'arrow':
      return (
        <svg {...props} width={17} height={17}>
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      );
    case 'plus':
      return (
        <svg {...props} width={15} height={15} strokeWidth={2.4}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case 'minus':
      return (
        <svg {...props} width={15} height={15} strokeWidth={2.4}>
          <path d="M5 12h14" />
        </svg>
      );
    case 'trash':
      return (
        <svg {...props} width={15} height={15}>
          <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
        </svg>
      );
    case 'check':
      return (
        <svg {...props} width={15} height={15}>
          <polyline points="20 6 9 17 4 12" />
        </svg>
      );
  }
}
