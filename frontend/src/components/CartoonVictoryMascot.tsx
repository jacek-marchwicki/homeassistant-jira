import { useId } from 'react';
import { MascotId } from '../utils/celebrationMascots.ts';

export interface CartoonVictoryMascotProps {
  mascotId: MascotId;
  variant?: 'idle' | 'grand' | 'static';
  size?: number;
  className?: string;
}

/**
 * Renders one of the 12 hand-crafted animated inline SVG cartoon mascots.
 * Uses React `useId()` to scope SVG gradient definitions so multiple mascots
 * can render simultaneously (e.g. in Settings or across columns) without ID clashes.
 */
export function CartoonVictoryMascot({
  mascotId,
  variant = 'idle',
  size = 136,
  className = '',
}: CartoonVictoryMascotProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const uid = `${mascotId}-${variant}-${reactId}`;

  return (
    <div
      data-testid={`mascot-${mascotId}`}
      data-variant={variant}
      className={`mascot-stage mascot-${variant} ${className}`.trim()}
      style={{ width: size, height: size }}
    >
      <MascotArtwork mascotId={mascotId} uid={uid} size={size} />
    </div>
  );
}

interface MascotArtworkProps {
  mascotId: MascotId;
  uid: string;
  size: number;
}

function MascotArtwork({ mascotId, uid, size }: MascotArtworkProps) {
  switch (mascotId) {
    case 'astro-cat':
      return (
        <svg viewBox="0 0 200 200" width={size} height={size} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={`suit-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f8fafc" />
              <stop offset="100%" stopColor="#cbd5e1" />
            </linearGradient>
            <radialGradient id={`glass-${uid}`} cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.22" />
            </radialGradient>
          </defs>
          <ellipse className="mascot-shadow" cx="100" cy="178" rx="40" ry="8" fill="#0f172a" opacity="0.28" />
          <path className="mascot-sparkle-1" d="M32 38 L35 46 L43 49 L35 52 L32 60 L29 52 L21 49 L29 46 Z" fill="#fde047" />
          <path className="mascot-sparkle-2" d="M168 38 L170.5 45.5 L178 48 L170.5 50.5 L168 58 L165.5 50.5 L158 48 L165.5 45.5 Z" fill="#c084fc" />
          <g className="mascot-orbit">
            <circle cx="164" cy="134" r="7" fill="#fb7185" />
            <ellipse cx="164" cy="134" rx="13" ry="3.5" transform="rotate(-20 164 134)" stroke="#fde047" strokeWidth="2" />
          </g>
          <g className="mascot-body">
            <g className="mascot-flame">
              <path d="M84 150 Q92 174 100 156 Q108 174 116 150 Z" fill="#f97316" />
              <path d="M90 150 Q100 166 110 150 Z" fill="#fde047" />
            </g>
            <rect x="64" y="106" width="72" height="44" rx="14" fill="#64748b" stroke="#334155" strokeWidth="2.5" />
            <g className="mascot-arm-left">
              <path d="M72 114 Q48 100 44 82" stroke="#e2e8f0" strokeWidth="12" strokeLinecap="round" />
              <circle cx="43" cy="80" r="7.5" fill="#38bdf8" stroke="#0284c7" strokeWidth="2" />
            </g>
            <g className="mascot-arm-right">
              <path d="M128 114 Q152 100 156 82" stroke="#e2e8f0" strokeWidth="12" strokeLinecap="round" />
              <circle cx="157" cy="80" r="7.5" fill="#38bdf8" stroke="#0284c7" strokeWidth="2" />
            </g>
            <rect x="72" y="104" width="56" height="48" rx="22" fill={`url(#suit-${uid})`} stroke="#475569" strokeWidth="3" />
            <path d="M100 116 L102.5 122 L109 122.5 L104 126.5 L105.5 133 L100 129.5 L94.5 133 L96 126.5 L91 122.5 L97.5 122 Z" fill="#f59e0b" />
            <rect x="76" y="144" width="18" height="14" rx="7" fill="#38bdf8" stroke="#0369a1" strokeWidth="2.5" />
            <rect x="106" y="144" width="18" height="14" rx="7" fill="#38bdf8" stroke="#0369a1" strokeWidth="2.5" />
            <path d="M72 56 L66 36 L86 46 Z" fill="#fb923c" stroke="#c2410c" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M128 56 L134 36 L114 46 Z" fill="#fb923c" stroke="#c2410c" strokeWidth="2.5" strokeLinejoin="round" />
            <circle cx="100" cy="74" r="32" fill="#fdba74" stroke="#c2410c" strokeWidth="2.5" />
            <path d="M94 44 L96 52 M100 43 L100 53 M106 44 L104 52" stroke="#ea580c" strokeWidth="3" strokeLinecap="round" />
            <g className="mascot-eyes">
              <ellipse cx="88" cy="73" rx="5.5" ry="7" fill="#1e293b" />
              <circle cx="90" cy="70.5" r="2.2" fill="#ffffff" />
              <ellipse cx="112" cy="73" rx="5.5" ry="7" fill="#1e293b" />
              <circle cx="114" cy="70.5" r="2.2" fill="#ffffff" />
            </g>
            <ellipse cx="78" cy="82" rx="5" ry="3" fill="#fb7185" opacity="0.55" />
            <ellipse cx="122" cy="82" rx="5" ry="3" fill="#fb7185" opacity="0.55" />
            <polygon points="100,79 96,83 104,83" fill="#fb7185" />
            <path d="M92 85 Q96 90 100 85 Q104 90 108 85" stroke="#1e293b" strokeWidth="2.5" strokeLinecap="round" fill="none" />
            <circle cx="100" cy="72" r="42" fill={`url(#glass-${uid})`} stroke="#94a3b8" strokeWidth="3.5" />
            <path d="M72 52 C78 40 92 36 106 38" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" opacity="0.75" />
          </g>
        </svg>
      );

    case 'astro-dino':
      return (
        <svg viewBox="0 0 200 200" width={size} height={size} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={`suit-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f8fafc" />
              <stop offset="100%" stopColor="#cbd5e1" />
            </linearGradient>
            <linearGradient id={`dino-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4ade80" />
              <stop offset="100%" stopColor="#10b981" />
            </linearGradient>
            <radialGradient id={`glass-${uid}`} cx="34%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.22" />
            </radialGradient>
          </defs>
          <ellipse className="mascot-shadow" cx="100" cy="178" rx="42" ry="8" fill="#0f172a" opacity="0.28" />
          <path className="mascot-sparkle-1" d="M30 38 L33 46 L41 49 L33 52 L30 60 L27 52 L19 49 L27 46 Z" fill="#fde047" />
          <path className="mascot-sparkle-2" d="M168 34 L170.5 41.5 L178 44 L170.5 46.5 L168 54 L165.5 46.5 L158 44 L165.5 41.5 Z" fill="#34d399" />
          <g className="mascot-orbit">
            <circle cx="34" cy="112" r="8" fill="#fbbf24" />
            <circle cx="32" cy="110" r="2" fill="#f59e0b" />
            <circle cx="37" cy="115" r="1.6" fill="#f59e0b" />
          </g>
          <g className="mascot-body">
            <g className="mascot-flame">
              <path d="M84 152 Q92 176 100 158 Q108 176 116 152 Z" fill="#f97316" />
              <path d="M90 152 Q100 168 110 152 Z" fill="#fde047" />
            </g>
            <g className="mascot-tail">
              <path d="M72 136 C44 138 26 124 28 112 C40 118 54 122 72 122 Z" fill="#4ade80" stroke="#047857" strokeWidth="2.8" strokeLinejoin="round" />
              <path d="M48 117 L44 108 L54 114 Z" fill="#facc15" stroke="#ca8a04" strokeWidth="1.5" />
              <path d="M60 120 L58 111 L66 118 Z" fill="#fb923c" stroke="#c2410c" strokeWidth="1.5" />
            </g>
            <rect x="64" y="108" width="72" height="44" rx="14" fill="#64748b" stroke="#334155" strokeWidth="2.5" />
            <g className="mascot-arm-left">
              <path d="M72 118 Q50 106 46 88" stroke="#e2e8f0" strokeWidth="11" strokeLinecap="round" />
              <circle cx="45" cy="86" r="7" fill="#10b981" stroke="#047857" strokeWidth="2" />
            </g>
            <g className="mascot-arm-right">
              <path d="M128 118 Q148 106 154 88" stroke="#e2e8f0" strokeWidth="11" strokeLinecap="round" />
              <circle cx="155" cy="86" r="7" fill="#10b981" stroke="#047857" strokeWidth="2" />
              <line x1="156" y1="84" x2="162" y2="44" stroke="#94a3b8" strokeWidth="3" strokeLinecap="round" />
              <path d="M162 46 L186 52 L160 62 Z" fill="#f59e0b" stroke="#b45309" strokeWidth="2" strokeLinejoin="round" />
              <circle cx="169" cy="53" r="3" fill="#fef08a" />
            </g>
            <rect x="72" y="106" width="56" height="48" rx="22" fill={`url(#suit-${uid})`} stroke="#475569" strokeWidth="3" />
            <rect x="86" y="118" width="28" height="16" rx="5" fill="#1e293b" />
            <circle cx="93" cy="126" r="3" fill="#4ade80" />
            <circle cx="101" cy="126" r="3" fill="#facc15" />
            <circle cx="109" cy="126" r="3" fill="#38bdf8" />
            <rect x="76" y="146" width="18" height="14" rx="7" fill="#10b981" stroke="#047857" strokeWidth="2.5" />
            <rect x="106" y="146" width="18" height="14" rx="7" fill="#10b981" stroke="#047857" strokeWidth="2.5" />
            <ellipse cx="100" cy="108" rx="28" ry="6" fill="#38bdf8" stroke="#0284c7" strokeWidth="2" />
            <path d="M84 44 L78 34 L92 40 Z" fill="#facc15" stroke="#ca8a04" strokeWidth="2" strokeLinejoin="round" />
            <path d="M97 40 L98 29 L107 39 Z" fill="#fb923c" stroke="#c2410c" strokeWidth="2" strokeLinejoin="round" />
            <path d="M111 43 L118 34 L119 46 Z" fill="#facc15" stroke="#ca8a04" strokeWidth="2" strokeLinejoin="round" />
            <path d="M70 74 C70 50 84 40 102 40 C122 40 134 52 134 72 C134 90 120 102 100 102 C80 102 70 90 70 74 Z" fill={`url(#dino-${uid})`} stroke="#047857" strokeWidth="2.5" />
            <circle cx="78" cy="60" r="4" fill="#22c55e" opacity="0.6" />
            <circle cx="122" cy="58" r="3.5" fill="#22c55e" opacity="0.6" />
            <ellipse cx="79" cy="82" rx="5.5" ry="3.2" fill="#fb7185" opacity="0.55" />
            <ellipse cx="121" cy="82" rx="5.5" ry="3.2" fill="#fb7185" opacity="0.55" />
            <g className="mascot-eyes">
              <ellipse cx="88" cy="70" rx="6" ry="7.5" fill="#1e293b" />
              <circle cx="90" cy="67.5" r="2.4" fill="#ffffff" />
              <ellipse cx="112" cy="70" rx="6" ry="7.5" fill="#1e293b" />
              <circle cx="114" cy="67.5" r="2.4" fill="#ffffff" />
            </g>
            <path d="M88 83 Q100 97 112 83 Z" fill="#9f1239" stroke="#1e293b" strokeWidth="2.2" strokeLinejoin="round" />
            <polygon points="94,84 97,89 100,84" fill="#ffffff" />
            <circle cx="100" cy="71" r="43" fill={`url(#glass-${uid})`} stroke="#94a3b8" strokeWidth="3.5" />
            <path d="M70 50 C77 38 92 33 107 36" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" opacity="0.75" />
          </g>
        </svg>
      );

    case 'astro-dragon':
      return (
        <svg viewBox="0 0 200 200" width={size} height={size} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={`drag-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#a78bfa" />
              <stop offset="100%" stopColor="#7c3aed" />
            </linearGradient>
            <linearGradient id={`wing-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#818cf8" />
            </linearGradient>
            <radialGradient id={`glass-${uid}`} cx="35%" cy="30%" r="72%">
              <stop offset="0%" stopColor="#f0f9ff" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.22" />
            </radialGradient>
          </defs>
          <ellipse className="mascot-shadow" cx="100" cy="178" rx="42" ry="8" fill="#0f172a" opacity="0.28" />
          <path className="mascot-sparkle-1" d="M30 40 L33 48 L41 51 L33 54 L30 62 L27 54 L19 51 L27 48 Z" fill="#fde047" />
          <path className="mascot-sparkle-2" d="M168 38 L170.5 45.5 L178 48 L170.5 50.5 L168 58 L165.5 50.5 L158 48 L165.5 45.5 Z" fill="#fb7185" />
          <g className="mascot-orbit">
            <circle cx="164" cy="134" r="6.5" fill="#34d399" />
            <ellipse cx="164" cy="134" rx="12" ry="3.2" transform="rotate(-18 164 134)" stroke="#fde047" strokeWidth="2" />
          </g>
          <g className="mascot-body">
            <g className="mascot-wing-left">
              <path d="M74 114 C46 92 22 98 20 116 C34 116 40 124 38 134 C50 128 60 128 74 130 Z" fill={`url(#wing-${uid})`} stroke="#4338ca" strokeWidth="2.5" strokeLinejoin="round" />
            </g>
            <g className="mascot-wing-right">
              <path d="M126 114 C154 92 178 98 180 116 C166 116 160 124 162 134 C150 128 140 128 126 130 Z" fill={`url(#wing-${uid})`} stroke="#4338ca" strokeWidth="2.5" strokeLinejoin="round" />
            </g>
            <g className="mascot-flame">
              <path d="M84 152 Q92 176 100 158 Q108 176 116 152 Z" fill="#ec4899" />
              <path d="M90 152 Q100 168 110 152 Z" fill="#fde047" />
            </g>
            <g className="mascot-tail">
              <path d="M74 140 C50 146 34 136 34 126" stroke="#7c3aed" strokeWidth="9" strokeLinecap="round" />
              <path d="M34 126 L24 116 L38 114 L42 126 Z" fill="#fbbf24" stroke="#b45309" strokeWidth="1.8" strokeLinejoin="round" />
            </g>
            <g className="mascot-arm-left">
              <path d="M74 118 Q56 108 52 94" stroke="#e2e8f0" strokeWidth="10" strokeLinecap="round" />
              <circle cx="51" cy="92" r="6.5" fill="#fbbf24" stroke="#b45309" strokeWidth="2" />
            </g>
            <g className="mascot-arm-right">
              <path d="M126 118 Q144 108 148 94" stroke="#e2e8f0" strokeWidth="10" strokeLinecap="round" />
              <circle cx="149" cy="92" r="6.5" fill="#fbbf24" stroke="#b45309" strokeWidth="2" />
            </g>
            <rect x="74" y="106" width="52" height="48" rx="22" fill="#f8fafc" stroke="#475569" strokeWidth="3" />
            <path d="M100 116 L103 123 L110 124 L105 128 L106.5 135 L100 131.5 L93.5 135 L95 128 L90 124 L97 123 Z" fill="#fbbf24" />
            <rect x="77" y="146" width="17" height="13" rx="6.5" fill="#7c3aed" stroke="#4c1d95" strokeWidth="2.5" />
            <rect x="106" y="146" width="17" height="13" rx="6.5" fill="#7c3aed" stroke="#4c1d95" strokeWidth="2.5" />
            <ellipse cx="100" cy="108" rx="27" ry="5.5" fill="#fbbf24" stroke="#b45309" strokeWidth="2" />
            <path d="M78 46 Q72 28 84 32 Q88 38 88 46 Z" fill="#fbbf24" stroke="#b45309" strokeWidth="2" />
            <path d="M122 46 Q128 28 116 32 Q112 38 112 46 Z" fill="#fbbf24" stroke="#b45309" strokeWidth="2" />
            <circle cx="100" cy="74" r="30" fill={`url(#drag-${uid})`} stroke="#5b21b6" strokeWidth="2.5" />
            <ellipse cx="100" cy="86" rx="18" ry="12" fill="#ddd6fe" />
            <circle cx="94" cy="81" r="1.8" fill="#5b21b6" />
            <circle cx="106" cy="81" r="1.8" fill="#5b21b6" />
            <g className="mascot-eyes">
              <ellipse cx="87" cy="69" rx="5.8" ry="7.2" fill="#1e293b" />
              <circle cx="89" cy="66.5" r="2.3" fill="#ffffff" />
              <ellipse cx="113" cy="69" rx="5.8" ry="7.2" fill="#1e293b" />
              <circle cx="115" cy="66.5" r="2.3" fill="#ffffff" />
            </g>
            <ellipse cx="77" cy="80" rx="5" ry="3" fill="#fb7185" opacity="0.55" />
            <ellipse cx="123" cy="80" rx="5" ry="3" fill="#fb7185" opacity="0.55" />
            <path d="M90 87 Q100 97 110 87" stroke="#1e293b" strokeWidth="2.5" strokeLinecap="round" fill="none" />
            <circle cx="79" cy="36" r="12" fill={`url(#glass-${uid})`} stroke="#94a3b8" strokeWidth="3" />
            <circle cx="121" cy="36" r="12" fill={`url(#glass-${uid})`} stroke="#94a3b8" strokeWidth="3" />
            <circle cx="100" cy="73" r="41" fill={`url(#glass-${uid})`} stroke="#94a3b8" strokeWidth="3.5" />
            <path d="M72 54 C78 42 92 38 106 40" stroke="#ffffff" strokeWidth="3.8" strokeLinecap="round" opacity="0.75" />
          </g>
        </svg>
      );

    case 'cosmo-dragon':
      return (
        <svg viewBox="0 0 200 200" width={size} height={size} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={`cdrag-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2dd4bf" />
              <stop offset="100%" stopColor="#0284c7" />
            </linearGradient>
            <linearGradient id={`cwing-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fde047" />
              <stop offset="100%" stopColor="#fb923c" />
            </linearGradient>
          </defs>
          <ellipse className="mascot-shadow" cx="100" cy="176" rx="44" ry="8.5" fill="#0f172a" opacity="0.28" />
          <path className="mascot-sparkle-1" d="M34 36 L37 44 L45 47 L37 50 L34 58 L31 50 L23 47 L31 44 Z" fill="#fde047" />
          <path className="mascot-sparkle-2" d="M168 38 L170.5 45.5 L178 48 L170.5 50.5 L168 58 L165.5 50.5 L158 48 L165.5 45.5 Z" fill="#38bdf8" />
          <path className="mascot-sparkle-3" d="M164 134 L166.5 141.5 L174 144 L166.5 146.5 L164 154 L161.5 146.5 L154 144 L161.5 141.5 Z" fill="#fb7185" />
          <g className="mascot-body">
            <g className="mascot-wing-left">
              <path d="M74 108 C42 74 18 88 22 114 C36 112 42 120 40 132 C54 124 64 124 76 128 Z" fill={`url(#cwing-${uid})`} stroke="#c2410c" strokeWidth="2.5" strokeLinejoin="round" />
            </g>
            <g className="mascot-wing-right">
              <path d="M126 108 C158 74 182 88 178 114 C164 112 158 120 160 132 C146 124 136 124 124 128 Z" fill={`url(#cwing-${uid})`} stroke="#c2410c" strokeWidth="2.5" strokeLinejoin="round" />
            </g>
            <g className="mascot-tail">
              <path d="M74 142 C46 150 28 134 36 118" stroke="#0284c7" strokeWidth="10" strokeLinecap="round" />
              <path d="M36 104 L39 112 L47 113 L41 118 L43 126 L36 121 L29 126 L31 118 L25 113 L33 112 Z" fill="#fde047" stroke="#d97706" strokeWidth="2" />
            </g>
            <ellipse cx="82" cy="156" rx="14" ry="9" fill="#0369a1" stroke="#0c4a6e" strokeWidth="2.5" />
            <ellipse cx="118" cy="156" rx="14" ry="9" fill="#0369a1" stroke="#0c4a6e" strokeWidth="2.5" />
            <ellipse cx="100" cy="128" rx="34" ry="32" fill={`url(#cdrag-${uid})`} stroke="#0369a1" strokeWidth="3" />
            <ellipse cx="100" cy="132" rx="22" ry="22" fill="#fef08a" />
            <path d="M84 124 Q100 130 116 124" stroke="#f59e0b" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M84 136 Q100 142 116 136" stroke="#f59e0b" strokeWidth="2.5" strokeLinecap="round" />
            <g className="mascot-arm-left">
              <path d="M74 116 Q56 104 52 92" stroke="#14b8a6" strokeWidth="10" strokeLinecap="round" />
            </g>
            <g className="mascot-arm-right">
              <path d="M126 116 Q144 104 148 92" stroke="#14b8a6" strokeWidth="10" strokeLinecap="round" />
            </g>
            <path d="M76 54 Q66 30 82 36 Q87 44 86 52 Z" fill="#fde047" stroke="#ca8a04" strokeWidth="2.5" />
            <path d="M124 54 Q134 30 118 36 Q113 44 114 52 Z" fill="#fde047" stroke="#ca8a04" strokeWidth="2.5" />
            <path d="M68 68 L54 60 L64 78 Z" fill="#2dd4bf" stroke="#0369a1" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M132 68 L146 60 L136 78 Z" fill="#2dd4bf" stroke="#0369a1" strokeWidth="2.2" strokeLinejoin="round" />
            <circle cx="100" cy="76" r="33" fill={`url(#cdrag-${uid})`} stroke="#0369a1" strokeWidth="3" />
            <ellipse cx="100" cy="88" rx="20" ry="13" fill="#ccfbf1" />
            <circle cx="93" cy="82" r="2" fill="#0369a1" />
            <circle cx="107" cy="82" r="2" fill="#0369a1" />
            <path d="M100 50 L102 55 L107 56 L103 59 L104 64 L100 61 L96 64 L97 59 L93 56 L98 55 Z" fill="#fef08a" />
            <g className="mascot-eyes">
              <ellipse cx="86" cy="71" rx="6" ry="7.8" fill="#1e293b" />
              <circle cx="88.2" cy="68.5" r="2.5" fill="#ffffff" />
              <ellipse cx="114" cy="71" rx="6" ry="7.8" fill="#1e293b" />
              <circle cx="116.2" cy="68.5" r="2.5" fill="#ffffff" />
            </g>
            <ellipse cx="76" cy="83" rx="5.5" ry="3.2" fill="#fb7185" opacity="0.55" />
            <ellipse cx="124" cy="83" rx="5.5" ry="3.2" fill="#fb7185" opacity="0.55" />
            <path d="M88 89 Q100 102 112 89 Z" fill="#be123c" stroke="#1e293b" strokeWidth="2.2" strokeLinejoin="round" />
          </g>
        </svg>
      );

    case 'rocket-fox':
      return (
        <svg viewBox="0 0 200 200" width={size} height={size} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={`fox-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fb923c" />
              <stop offset="100%" stopColor="#ea580c" />
            </linearGradient>
          </defs>
          <ellipse className="mascot-shadow" cx="100" cy="178" rx="40" ry="8" fill="#0f172a" opacity="0.28" />
          <path className="mascot-sparkle-1" d="M32 38 L35 46 L43 49 L35 52 L32 60 L29 52 L21 49 L29 46 Z" fill="#fde047" />
          <path className="mascot-sparkle-2" d="M168 38 L170.5 45.5 L178 48 L170.5 50.5 L168 58 L165.5 50.5 L158 48 L165.5 45.5 Z" fill="#38bdf8" />
          <g className="mascot-body">
            <g className="mascot-tail">
              <path d="M74 136 C42 146 22 126 28 106 C42 108 58 118 74 122 Z" fill="#f97316" stroke="#c2410c" strokeWidth="2.5" strokeLinejoin="round" />
              <path d="M28 106 C36 106 42 110 44 118 C36 122 28 118 28 106 Z" fill="#fff7ed" />
            </g>
            <g className="mascot-flame">
              <path d="M72 150 Q78 172 84 150 Z" fill="#f97316" />
              <path d="M75 150 Q78 164 81 150 Z" fill="#fde047" />
              <path d="M116 150 Q122 172 128 150 Z" fill="#f97316" />
              <path d="M119 150 Q122 164 125 150 Z" fill="#fde047" />
            </g>
            <rect x="64" y="106" width="18" height="44" rx="9" fill="#94a3b8" stroke="#334155" strokeWidth="2.5" />
            <rect x="118" y="106" width="18" height="44" rx="9" fill="#94a3b8" stroke="#334155" strokeWidth="2.5" />
            <g className="mascot-arm-left">
              <path d="M74 118 Q52 104 48 86" stroke="#f97316" strokeWidth="11" strokeLinecap="round" />
              <circle cx="47" cy="84" r="6.5" fill="#1e293b" />
            </g>
            <g className="mascot-arm-right">
              <path d="M126 118 Q148 104 152 86" stroke="#f97316" strokeWidth="11" strokeLinecap="round" />
              <circle cx="153" cy="84" r="6.5" fill="#1e293b" />
            </g>
            <rect x="74" y="104" width="52" height="48" rx="22" fill="#0284c7" stroke="#0c4a6e" strokeWidth="3" />
            <path d="M88 106 L100 120 L112 106" fill="#fef08a" />
            <path d="M100 124 L102.5 130 L109 130.5 L104 134.5 L105.5 141 L100 137.5 L94.5 141 L96 134.5 L91 130.5 L97.5 130 Z" fill="#fde047" />
            <rect x="77" y="145" width="17" height="13" rx="6.5" fill="#1e293b" />
            <rect x="106" y="145" width="17" height="13" rx="6.5" fill="#1e293b" />
            <path d="M72 60 L60 28 L92 48 Z" fill={`url(#fox-${uid})`} stroke="#c2410c" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M71 52 L66 36 L82 46 Z" fill="#ffedd5" />
            <path d="M128 60 L140 28 L108 48 Z" fill={`url(#fox-${uid})`} stroke="#c2410c" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M129 52 L134 36 L118 46 Z" fill="#ffedd5" />
            <ellipse cx="100" cy="76" rx="36" ry="30" fill={`url(#fox-${uid})`} stroke="#c2410c" strokeWidth="2.5" />
            <path d="M64 78 Q82 78 100 94 Q118 78 136 78 C134 98 118 106 100 106 C82 106 66 98 64 78 Z" fill="#fff7ed" />
            <rect x="66" y="48" width="68" height="10" rx="5" fill="#334155" />
            <circle cx="86" cy="53" r="10" fill="#38bdf8" stroke="#e2e8f0" strokeWidth="3" />
            <circle cx="114" cy="53" r="10" fill="#38bdf8" stroke="#e2e8f0" strokeWidth="3" />
            <path d="M82 49 L89 49 M110 49 L117 49" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" />
            <g className="mascot-eyes">
              <ellipse cx="87" cy="76" rx="5.5" ry="6.8" fill="#1e293b" />
              <circle cx="89" cy="73.5" r="2.2" fill="#ffffff" />
              <ellipse cx="113" cy="76" rx="5.5" ry="6.8" fill="#1e293b" />
              <circle cx="115" cy="73.5" r="2.2" fill="#ffffff" />
            </g>
            <ellipse cx="100" cy="84" rx="5" ry="3.5" fill="#1e293b" />
            <path d="M91 90 Q100 98 109 90" stroke="#1e293b" strokeWidth="2.5" strokeLinecap="round" fill="none" />
          </g>
        </svg>
      );

    case 'cosmo-bot':
      return (
        <svg viewBox="0 0 200 200" width={size} height={size} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={`bot-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f8fafc" />
              <stop offset="100%" stopColor="#cbd5e1" />
            </linearGradient>
            <linearGradient id={`visor-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#0f172a" />
              <stop offset="100%" stopColor="#1e293b" />
            </linearGradient>
          </defs>
          <ellipse className="mascot-shadow" cx="100" cy="178" rx="38" ry="8" fill="#0f172a" opacity="0.28" />
          <path className="mascot-sparkle-1" d="M32 38 L35 46 L43 49 L35 52 L32 60 L29 52 L21 49 L29 46 Z" fill="#fde047" />
          <path className="mascot-sparkle-2" d="M168 38 L170.5 45.5 L178 48 L170.5 50.5 L168 58 L165.5 50.5 L158 48 L165.5 45.5 Z" fill="#34d399" />
          <g className="mascot-body">
            <g className="mascot-flame">
              <path d="M84 152 Q100 176 116 152 Z" fill="#38bdf8" />
              <path d="M90 152 Q100 166 110 152 Z" fill="#e0f2fe" />
            </g>
            <g className="mascot-antenna">
              <line x1="100" y1="48" x2="100" y2="26" stroke="#64748b" strokeWidth="4" strokeLinecap="round" />
              <path d="M100 12 L103 20 L111 21 L105 26 L107 34 L100 29 L93 34 L95 26 L89 21 L97 20 Z" fill="#facc15" stroke="#d97706" strokeWidth="2" />
            </g>
            <g className="mascot-arm-left">
              <path d="M68 118 Q44 102 42 82" stroke="#94a3b8" strokeWidth="10" strokeLinecap="round" />
              <circle cx="42" cy="80" r="8" fill="#38bdf8" stroke="#0284c7" strokeWidth="2" />
            </g>
            <g className="mascot-arm-right">
              <path d="M132 118 Q156 102 158 82" stroke="#94a3b8" strokeWidth="10" strokeLinecap="round" />
              <circle cx="158" cy="80" r="8" fill="#38bdf8" stroke="#0284c7" strokeWidth="2" />
            </g>
            <rect x="70" y="106" width="60" height="46" rx="22" fill={`url(#bot-${uid})`} stroke="#475569" strokeWidth="3" />
            <circle cx="100" cy="129" r="13" fill="#0f172a" stroke="#38bdf8" strokeWidth="2.5" />
            <path d="M100 121 L102 126 L108 127 L103.5 130.5 L105 136 L100 133 L95 136 L96.5 130.5 L92 127 L98 126 Z" fill="#4ade80" />
            <rect x="54" y="64" width="12" height="24" rx="6" fill="#38bdf8" stroke="#0284c7" strokeWidth="2" />
            <rect x="134" y="64" width="12" height="24" rx="6" fill="#38bdf8" stroke="#0284c7" strokeWidth="2" />
            <rect x="64" y="46" width="72" height="58" rx="24" fill={`url(#bot-${uid})`} stroke="#475569" strokeWidth="3" />
            <rect x="72" y="55" width="56" height="40" rx="15" fill={`url(#visor-${uid})`} />
            <g className="mascot-eyes">
              <path d="M81 74 Q87 65 93 74" stroke="#38bdf8" strokeWidth="4" strokeLinecap="round" fill="none" />
              <path d="M107 74 Q113 65 119 74" stroke="#38bdf8" strokeWidth="4" strokeLinecap="round" fill="none" />
            </g>
            <circle cx="80" cy="82" r="3" fill="#fb7185" opacity="0.75" />
            <circle cx="120" cy="82" r="3" fill="#fb7185" opacity="0.75" />
            <path d="M93 82 Q100 90 107 82" stroke="#4ade80" strokeWidth="3.5" strokeLinecap="round" fill="none" />
          </g>
        </svg>
      );

    case 'astro-unicorn':
      return (
        <svg viewBox="0 0 200 200" width={size} height={size} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={`horn-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f472b6" />
              <stop offset="50%" stopColor="#fde047" />
              <stop offset="100%" stopColor="#38bdf8" />
            </linearGradient>
            <linearGradient id={`uflame-${uid}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#f472b6" />
              <stop offset="50%" stopColor="#fde047" />
              <stop offset="100%" stopColor="#38bdf8" />
            </linearGradient>
            <radialGradient id={`glass-${uid}`} cx="35%" cy="30%" r="72%">
              <stop offset="0%" stopColor="#fdf4ff" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#c084fc" stopOpacity="0.22" />
            </radialGradient>
          </defs>
          <ellipse className="mascot-shadow" cx="100" cy="178" rx="40" ry="8" fill="#0f172a" opacity="0.28" />
          <path className="mascot-sparkle-1" d="M30 42 L33 50 L41 53 L33 56 L30 64 L27 56 L19 53 L27 50 Z" fill="#f472b6" />
          <path className="mascot-sparkle-2" d="M168 38 L170.5 45.5 L178 48 L170.5 50.5 L168 58 L165.5 50.5 L158 48 L165.5 45.5 Z" fill="#fde047" />
          <path className="mascot-sparkle-3" d="M166 132 L168.5 139.5 L176 142 L168.5 144.5 L166 152 L163.5 144.5 L156 142 L163.5 139.5 Z" fill="#38bdf8" />
          <g className="mascot-body">
            <g className="mascot-wing-left">
              <path d="M74 114 C48 96 28 104 30 120 C40 120 44 128 46 134 C56 130 64 130 74 130 Z" fill="#fdf4ff" stroke="#c084fc" strokeWidth="2.5" strokeLinejoin="round" />
            </g>
            <g className="mascot-wing-right">
              <path d="M126 114 C152 96 172 104 170 120 C160 120 156 128 154 134 C144 130 136 130 126 130 Z" fill="#fdf4ff" stroke="#c084fc" strokeWidth="2.5" strokeLinejoin="round" />
            </g>
            <g className="mascot-flame">
              <path d="M82 152 Q92 178 100 158 Q108 178 118 152 Z" fill={`url(#uflame-${uid})`} />
              <path d="M90 152 Q100 168 110 152 Z" fill="#ffffff" opacity="0.8" />
            </g>
            <g className="mascot-tail">
              <path d="M74 138 C50 144 36 130 42 118" stroke="#f472b6" strokeWidth="10" strokeLinecap="round" />
              <path d="M72 141 C52 146 40 134 46 124" stroke="#38bdf8" strokeWidth="5" strokeLinecap="round" />
            </g>
            <g className="mascot-arm-left">
              <path d="M74 118 Q54 106 50 88" stroke="#f8fafc" strokeWidth="11" strokeLinecap="round" />
              <circle cx="49" cy="86" r="7" fill="#f472b6" stroke="#db2777" strokeWidth="2" />
            </g>
            <g className="mascot-arm-right">
              <path d="M126 118 Q146 106 150 88" stroke="#f8fafc" strokeWidth="11" strokeLinecap="round" />
              <circle cx="151" cy="86" r="7" fill="#38bdf8" stroke="#0284c7" strokeWidth="2" />
            </g>
            <rect x="73" y="106" width="54" height="48" rx="22" fill="#f8fafc" stroke="#94a3b8" strokeWidth="3" />
            <path d="M74 128 H126" stroke="#f472b6" strokeWidth="4" />
            <path d="M100 116 L102.5 122 L109 122.5 L104 126.5 L105.5 133 L100 129.5 L94.5 133 L96 126.5 L91 122.5 L97.5 122 Z" fill="#fde047" stroke="#eab308" strokeWidth="1.2" />
            <rect x="76" y="146" width="18" height="13" rx="6.5" fill="#ec4899" stroke="#be185d" strokeWidth="2.5" />
            <rect x="106" y="146" width="18" height="13" rx="6.5" fill="#ec4899" stroke="#be185d" strokeWidth="2.5" />
            <ellipse cx="100" cy="108" rx="27" ry="5.5" fill="#c084fc" stroke="#9333ea" strokeWidth="2" />
            <path d="M75 56 L67 38 L86 48 Z" fill="#ffffff" stroke="#cbd5e1" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M125 56 L133 38 L114 48 Z" fill="#ffffff" stroke="#cbd5e1" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M93 48 L100 16 L107 48 Z" fill={`url(#horn-${uid})`} stroke="#d97706" strokeWidth="2" strokeLinejoin="round" />
            <circle cx="100" cy="76" r="30" fill="#ffffff" stroke="#cbd5e1" strokeWidth="2.5" />
            <path d="M76 62 C82 46 98 44 106 54 C112 46 122 50 124 62 C116 56 106 60 98 56 C90 60 82 58 76 62 Z" fill="#f472b6" />
            <path d="M84 56 C92 48 104 48 112 56" stroke="#38bdf8" strokeWidth="4" strokeLinecap="round" />
            <ellipse cx="100" cy="90" rx="17" ry="11" fill="#fce7f3" />
            <g className="mascot-eyes">
              <ellipse cx="87" cy="74" rx="5.8" ry="7.2" fill="#1e293b" />
              <circle cx="89" cy="71.5" r="2.3" fill="#ffffff" />
              <ellipse cx="113" cy="74" rx="5.8" ry="7.2" fill="#1e293b" />
              <circle cx="115" cy="71.5" r="2.3" fill="#ffffff" />
            </g>
            <ellipse cx="77" cy="83" rx="5" ry="3" fill="#f472b6" opacity="0.55" />
            <ellipse cx="123" cy="83" rx="5" ry="3" fill="#f472b6" opacity="0.55" />
            <path d="M91 90 Q100 98 109 90" stroke="#1e293b" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M88 38 L100 10 L112 38 Z" fill={`url(#glass-${uid})`} stroke="#c084fc" strokeWidth="2.8" strokeLinejoin="round" />
            <circle cx="100" cy="75" r="40" fill={`url(#glass-${uid})`} stroke="#c084fc" strokeWidth="3.2" />
            <path d="M72 56 C78 44 92 40 106 42" stroke="#ffffff" strokeWidth="3.8" strokeLinecap="round" opacity="0.78" />
          </g>
        </svg>
      );

    case 'space-pup':
      return (
        <svg viewBox="0 0 200 200" width={size} height={size} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={`pup-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#d97706" />
            </linearGradient>
            <radialGradient id={`glass-${uid}`} cx="35%" cy="30%" r="72%">
              <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.22" />
            </radialGradient>
          </defs>
          <ellipse className="mascot-shadow" cx="100" cy="178" rx="40" ry="8" fill="#0f172a" opacity="0.28" />
          <path className="mascot-sparkle-1" d="M32 38 L35 46 L43 49 L35 52 L32 60 L29 52 L21 49 L29 46 Z" fill="#fde047" />
          <path className="mascot-sparkle-2" d="M168 38 L170.5 45.5 L178 48 L170.5 50.5 L168 58 L165.5 50.5 L158 48 L165.5 45.5 Z" fill="#38bdf8" />
          <g className="mascot-orbit">
            <circle cx="34" cy="128" r="7" fill="#fb923c" />
            <ellipse cx="34" cy="128" rx="13" ry="3.2" transform="rotate(18 34 128)" stroke="#fde047" strokeWidth="2" />
          </g>
          <g className="mascot-body">
            <g className="mascot-flame">
              <path d="M84 152 Q92 176 100 158 Q108 176 116 152 Z" fill="#f97316" />
              <path d="M90 152 Q100 168 110 152 Z" fill="#fde047" />
            </g>
            <g className="mascot-tail">
              <path d="M72 136 C48 136 38 118 46 108" stroke="#d97706" strokeWidth="11" strokeLinecap="round" />
            </g>
            <rect x="64" y="108" width="72" height="44" rx="14" fill="#64748b" stroke="#334155" strokeWidth="2.5" />
            <g className="mascot-arm-left">
              <path d="M72 116 Q50 102 46 84" stroke="#f8fafc" strokeWidth="12" strokeLinecap="round" />
              <circle cx="45" cy="82" r="7.5" fill="#ef4444" stroke="#b91c1c" strokeWidth="2" />
            </g>
            <g className="mascot-arm-right">
              <path d="M128 116 Q150 102 154 84" stroke="#f8fafc" strokeWidth="12" strokeLinecap="round" />
              <circle cx="155" cy="82" r="7.5" fill="#ef4444" stroke="#b91c1c" strokeWidth="2" />
            </g>
            <rect x="72" y="106" width="56" height="48" rx="22" fill="#f8fafc" stroke="#475569" strokeWidth="3" />
            <circle cx="100" cy="131" r="6" fill="#ef4444" />
            <circle cx="93" cy="123" r="2.6" fill="#ef4444" />
            <circle cx="100" cy="121" r="2.6" fill="#ef4444" />
            <circle cx="107" cy="123" r="2.6" fill="#ef4444" />
            <rect x="76" y="146" width="18" height="14" rx="7" fill="#ef4444" stroke="#b91c1c" strokeWidth="2.5" />
            <rect x="106" y="146" width="18" height="14" rx="7" fill="#ef4444" stroke="#b91c1c" strokeWidth="2.5" />
            <ellipse cx="100" cy="108" rx="28" ry="6" fill="#ef4444" stroke="#b91c1c" strokeWidth="2" />
            <g className="mascot-ear-left">
              <ellipse cx="68" cy="76" rx="10" ry="20" transform="rotate(14 68 76)" fill="#92400e" stroke="#78350f" strokeWidth="2.2" />
            </g>
            <g className="mascot-ear-right">
              <ellipse cx="132" cy="76" rx="10" ry="20" transform="rotate(-14 132 76)" fill="#92400e" stroke="#78350f" strokeWidth="2.2" />
            </g>
            <circle cx="100" cy="74" r="31" fill={`url(#pup-${uid})`} stroke="#b45309" strokeWidth="2.5" />
            <ellipse cx="86" cy="70" rx="12" ry="11" fill="#92400e" opacity="0.45" />
            <ellipse cx="100" cy="86" rx="17" ry="12" fill="#fef3c7" />
            <g className="mascot-eyes">
              <ellipse cx="87" cy="70" rx="5.8" ry="7.2" fill="#1e293b" />
              <circle cx="89" cy="67.5" r="2.3" fill="#ffffff" />
              <ellipse cx="113" cy="70" rx="5.8" ry="7.2" fill="#1e293b" />
              <circle cx="115" cy="67.5" r="2.3" fill="#ffffff" />
            </g>
            <ellipse cx="100" cy="80" rx="6" ry="4" fill="#1e293b" />
            <path d="M91 86 Q100 94 109 86" stroke="#1e293b" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M96 90 Q100 100 104 90 Z" fill="#fb7185" stroke="#be123c" strokeWidth="1.5" />
            <circle cx="100" cy="73" r="43" fill={`url(#glass-${uid})`} stroke="#94a3b8" strokeWidth="3.5" />
            <path d="M70 52 C77 40 92 35 107 38" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" opacity="0.75" />
          </g>
        </svg>
      );

    case 'galaxy-owl':
      return (
        <svg viewBox="0 0 200 200" width={size} height={size} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={`owl-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#818cf8" />
              <stop offset="100%" stopColor="#4338ca" />
            </linearGradient>
            <linearGradient id={`obelly-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e0e7ff" />
              <stop offset="100%" stopColor="#c7d2fe" />
            </linearGradient>
          </defs>
          <ellipse className="mascot-shadow" cx="100" cy="176" rx="40" ry="8" fill="#0f172a" opacity="0.28" />
          <path className="mascot-sparkle-1" d="M32 36 L35 44 L43 47 L35 50 L32 58 L29 50 L21 47 L29 44 Z" fill="#fde047" />
          <path className="mascot-sparkle-2" d="M168 38 L170.5 45.5 L178 48 L170.5 50.5 L168 58 L165.5 50.5 L158 48 L165.5 45.5 Z" fill="#38bdf8" />
          <path className="mascot-sparkle-3" d="M162 134 L164.5 141.5 L172 144 L164.5 146.5 L162 154 L159.5 146.5 L152 144 L159.5 141.5 Z" fill="#c084fc" />
          <g className="mascot-body">
            <g className="mascot-wing-left">
              <path d="M68 98 C34 86 22 108 32 130 C44 132 56 128 68 124 Z" fill="#4f46e5" stroke="#312e81" strokeWidth="2.5" strokeLinejoin="round" />
              <circle cx="44" cy="112" r="2.5" fill="#fde047" />
              <circle cx="52" cy="120" r="2" fill="#38bdf8" />
            </g>
            <g className="mascot-wing-right">
              <path d="M132 98 C166 86 178 108 168 130 C156 132 144 128 132 124 Z" fill="#4f46e5" stroke="#312e81" strokeWidth="2.5" strokeLinejoin="round" />
              <circle cx="156" cy="112" r="2.5" fill="#fde047" />
              <circle cx="148" cy="120" r="2" fill="#38bdf8" />
            </g>
            <path d="M82 152 L76 162 M84 152 L84 163 M86 152 L92 162" stroke="#f59e0b" strokeWidth="4.5" strokeLinecap="round" />
            <path d="M114 152 L108 162 M116 152 L116 163 M118 152 L124 162" stroke="#f59e0b" strokeWidth="4.5" strokeLinecap="round" />
            <path d="M66 56 L58 34 L84 48 Z" fill="#6366f1" stroke="#312e81" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M134 56 L142 34 L116 48 Z" fill="#6366f1" stroke="#312e81" strokeWidth="2.5" strokeLinejoin="round" />
            <ellipse cx="100" cy="102" rx="44" ry="52" fill={`url(#owl-${uid})`} stroke="#312e81" strokeWidth="3" />
            <ellipse cx="100" cy="122" rx="28" ry="26" fill={`url(#obelly-${uid})`} />
            <path d="M104 114 A10 10 0 1 0 104 132 A7.5 7.5 0 1 1 104 114 Z" fill="#f59e0b" />
            <circle cx="110" cy="121" r="2.2" fill="#f59e0b" />
            <rect x="66" y="48" width="68" height="8" rx="4" fill="#312e81" />
            <circle cx="85" cy="52" r="9.5" fill="#fde047" stroke="#b45309" strokeWidth="2.8" />
            <circle cx="115" cy="52" r="9.5" fill="#fde047" stroke="#b45309" strokeWidth="2.8" />
            <path d="M81 49 L87 49 M111 49 L117 49" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx="84" cy="78" r="15" fill="#eef2ff" />
            <circle cx="116" cy="78" r="15" fill="#eef2ff" />
            <g className="mascot-eyes">
              <circle cx="84" cy="78" r="9.5" fill="#f59e0b" />
              <circle cx="84" cy="78" r="6" fill="#1e293b" />
              <circle cx="86.5" cy="75.5" r="2.5" fill="#ffffff" />
              <circle cx="116" cy="78" r="9.5" fill="#f59e0b" />
              <circle cx="116" cy="78" r="6" fill="#1e293b" />
              <circle cx="118.5" cy="75.5" r="2.5" fill="#ffffff" />
            </g>
            <ellipse cx="70" cy="88" rx="5" ry="3" fill="#fb7185" opacity="0.55" />
            <ellipse cx="130" cy="88" rx="5" ry="3" fill="#fb7185" opacity="0.55" />
            <polygon points="100,82 94,90 100,95 106,90" fill="#fb923c" stroke="#c2410c" strokeWidth="1.8" strokeLinejoin="round" />
          </g>
        </svg>
      );

    case 'octo-pilot':
      return (
        <svg viewBox="0 0 200 200" width={size} height={size} fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={`ufo-${uid}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#94a3b8" />
              <stop offset="50%" stopColor="#f8fafc" />
              <stop offset="100%" stopColor="#64748b" />
            </linearGradient>
            <linearGradient id={`beam-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </linearGradient>
            <radialGradient id={`dome-${uid}`} cx="35%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.22" />
            </radialGradient>
          </defs>
          <path className="mascot-sparkle-1" d="M30 42 L33 50 L41 53 L33 56 L30 64 L27 56 L19 53 L27 50 Z" fill="#fde047" />
          <path className="mascot-sparkle-2" d="M170 40 L172.5 47.5 L180 50 L172.5 52.5 L170 60 L167.5 52.5 L160 50 L167.5 47.5 Z" fill="#f472b6" />
          <g className="mascot-body">
            <polygon className="mascot-ufo-beam" points="72,140 128,140 152,184 48,184" fill={`url(#beam-${uid})`} />
            <circle cx="100" cy="86" r="26" fill="#fb7185" stroke="#be123c" strokeWidth="2.5" />
            <g className="mascot-arm-left">
              <path d="M80 100 Q66 94 64 80" stroke="#fb7185" strokeWidth="8" strokeLinecap="round" />
            </g>
            <g className="mascot-arm-right">
              <path d="M120 100 Q134 94 136 80" stroke="#fb7185" strokeWidth="8" strokeLinecap="round" />
            </g>
            <circle cx="88" cy="68" r="4" fill="#fda4af" opacity="0.7" />
            <g className="mascot-eyes">
              <ellipse cx="90" cy="85" rx="5.2" ry="6.8" fill="#1e293b" />
              <circle cx="92" cy="82.5" r="2.2" fill="#ffffff" />
              <ellipse cx="110" cy="85" rx="5.2" ry="6.8" fill="#1e293b" />
              <circle cx="112" cy="82.5" r="2.2" fill="#ffffff" />
            </g>
            <ellipse cx="81" cy="93" rx="4.5" ry="2.6" fill="#f43f5e" opacity="0.55" />
            <ellipse cx="119" cy="93" rx="4.5" ry="2.6" fill="#f43f5e" opacity="0.55" />
            <path d="M93 94 Q100 102 107 94" stroke="#1e293b" strokeWidth="2.3" strokeLinecap="round" fill="none" />
            <path d="M56 112 C56 64 76 48 100 48 C124 48 144 64 144 112 Z" fill={`url(#dome-${uid})`} stroke="#94a3b8" strokeWidth="3.2" />
            <path d="M70 72 C76 60 88 56 100 56" stroke="#ffffff" strokeWidth="3.8" strokeLinecap="round" opacity="0.78" />
            <g className="mascot-antenna">
              <line x1="100" y1="48" x2="100" y2="30" stroke="#94a3b8" strokeWidth="3.5" strokeLinecap="round" />
              <circle cx="100" cy="26" r="6" fill="#2dd4bf" stroke="#0f766e" strokeWidth="2" />
            </g>
            <ellipse cx="100" cy="126" rx="58" ry="18" fill="#475569" stroke="#1e293b" strokeWidth="3" />
            <ellipse cx="100" cy="118" rx="68" ry="18" fill={`url(#ufo-${uid})`} stroke="#334155" strokeWidth="3" />
            <circle cx="52" cy="118" r="5" fill="#fde047" />
            <circle cx="75" cy="126" r="5" fill="#f472b6" />
            <circle cx="100" cy="129" r="5.5" fill="#2dd4bf" />
            <circle cx="125" cy="126" r="5" fill="#38bdf8" />
            <circle cx="148" cy="118" r="5" fill="#fde047" />
          </g>
        </svg>
      );

    case 'astro-panda':
      return (
        <svg viewBox="0 0 200 200" width={size} height={size} fill="none" aria-hidden="true">
          <defs>
            <radialGradient id={`glass-${uid}`} cx="35%" cy="30%" r="72%">
              <stop offset="0%" stopColor="#ecfdf5" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#34d399" stopOpacity="0.22" />
            </radialGradient>
          </defs>
          <ellipse className="mascot-shadow" cx="100" cy="178" rx="40" ry="8" fill="#0f172a" opacity="0.28" />
          <path className="mascot-sparkle-1" d="M30 42 L33 50 L41 53 L33 56 L30 64 L27 56 L19 53 L27 50 Z" fill="#fde047" />
          <path className="mascot-sparkle-2" d="M168 38 L170.5 45.5 L178 48 L170.5 50.5 L168 58 L165.5 50.5 L158 48 L165.5 45.5 Z" fill="#34d399" />
          <g className="mascot-body">
            <g className="mascot-flame">
              <path d="M84 152 Q92 176 100 158 Q108 176 116 152 Z" fill="#f97316" />
              <path d="M90 152 Q100 168 110 152 Z" fill="#fde047" />
            </g>
            <rect x="64" y="108" width="72" height="44" rx="14" fill="#64748b" stroke="#334155" strokeWidth="2.5" />
            <g className="mascot-arm-left">
              <path d="M72 118 Q50 104 46 86" stroke="#f8fafc" strokeWidth="12" strokeLinecap="round" />
              <circle cx="45" cy="84" r="7.5" fill="#1e293b" />
            </g>
            <g className="mascot-arm-right">
              <path d="M128 118 Q150 104 154 86" stroke="#f8fafc" strokeWidth="12" strokeLinecap="round" />
              <circle cx="155" cy="84" r="7.5" fill="#1e293b" />
              <path d="M158 52 L162 63 L174 64 L165 71 L168 82 L158 76 L148 82 L151 71 L142 64 L154 63 Z" fill="#fde047" stroke="#d97706" strokeWidth="2" />
            </g>
            <rect x="72" y="106" width="56" height="48" rx="22" fill="#f8fafc" stroke="#475569" strokeWidth="3" />
            <rect x="82" y="120" width="36" height="14" rx="7" fill="#10b981" />
            <circle cx="92" cy="127" r="2.8" fill="#fef08a" />
            <circle cx="100" cy="127" r="2.8" fill="#ffffff" />
            <circle cx="108" cy="127" r="2.8" fill="#fef08a" />
            <rect x="76" y="146" width="18" height="14" rx="7" fill="#1e293b" />
            <rect x="106" y="146" width="18" height="14" rx="7" fill="#1e293b" />
            <ellipse cx="100" cy="108" rx="28" ry="6" fill="#10b981" stroke="#047857" strokeWidth="2" />
            <circle cx="72" cy="44" r="11" fill="#1e293b" />
            <circle cx="128" cy="44" r="11" fill="#1e293b" />
            <circle cx="100" cy="74" r="31" fill="#ffffff" stroke="#cbd5e1" strokeWidth="2.5" />
            <ellipse cx="86" cy="72" rx="10" ry="12" transform="rotate(14 86 72)" fill="#1e293b" />
            <ellipse cx="114" cy="72" rx="10" ry="12" transform="rotate(-14 114 72)" fill="#1e293b" />
            <g className="mascot-eyes">
              <circle cx="87" cy="71" r="4" fill="#ffffff" />
              <circle cx="88" cy="70" r="1.8" fill="#1e293b" />
              <circle cx="113" cy="71" r="4" fill="#ffffff" />
              <circle cx="114" cy="70" r="1.8" fill="#1e293b" />
            </g>
            <ellipse cx="76" cy="83" rx="5" ry="3" fill="#fb7185" opacity="0.6" />
            <ellipse cx="124" cy="83" rx="5" ry="3" fill="#fb7185" opacity="0.6" />
            <ellipse cx="100" cy="80" rx="5.5" ry="3.5" fill="#1e293b" />
            <path d="M92 86 Q96 92 100 87 Q104 92 108 86" stroke="#1e293b" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <circle cx="72" cy="44" r="15" fill={`url(#glass-${uid})`} stroke="#94a3b8" strokeWidth="2.8" />
            <circle cx="128" cy="44" r="15" fill={`url(#glass-${uid})`} stroke="#94a3b8" strokeWidth="2.8" />
            <circle cx="100" cy="74" r="41" fill={`url(#glass-${uid})`} stroke="#94a3b8" strokeWidth="3.5" />
            <path d="M72 54 C78 42 92 38 106 40" stroke="#ffffff" strokeWidth="3.8" strokeLinecap="round" opacity="0.78" />
          </g>
        </svg>
      );

    case 'jet-penguin':
    default:
      return (
        <svg viewBox="0 0 200 200" width={size} height={size} fill="none" aria-hidden="true">
          <ellipse className="mascot-shadow" cx="100" cy="178" rx="40" ry="8" fill="#0f172a" opacity="0.28" />
          <path className="mascot-sparkle-1" d="M32 38 L35 46 L43 49 L35 52 L32 60 L29 52 L21 49 L29 46 Z" fill="#fde047" />
          <path className="mascot-sparkle-2" d="M168 38 L170.5 45.5 L178 48 L170.5 50.5 L168 58 L165.5 50.5 L158 48 L165.5 45.5 Z" fill="#38bdf8" />
          <g className="mascot-body">
            <g className="mascot-flame">
              <path d="M72 148 Q78 172 84 148 Z" fill="#f97316" />
              <path d="M75 148 Q78 162 81 148 Z" fill="#fde047" />
              <path d="M116 148 Q122 172 128 148 Z" fill="#f97316" />
              <path d="M119 148 Q122 162 125 148 Z" fill="#fde047" />
            </g>
            <rect x="64" y="100" width="18" height="48" rx="9" fill="#94a3b8" stroke="#334155" strokeWidth="2.5" />
            <rect x="118" y="100" width="18" height="48" rx="9" fill="#94a3b8" stroke="#334155" strokeWidth="2.5" />
            <g className="mascot-wing-left">
              <path d="M68 106 C42 94 28 106 36 126 C46 130 58 126 68 122 Z" fill="#1e293b" stroke="#0f172a" strokeWidth="2.5" strokeLinejoin="round" />
            </g>
            <g className="mascot-wing-right">
              <path d="M132 106 C158 94 172 106 164 126 C154 130 142 126 132 122 Z" fill="#1e293b" stroke="#0f172a" strokeWidth="2.5" strokeLinejoin="round" />
            </g>
            <ellipse cx="83" cy="156" rx="14" ry="8" fill="#f97316" stroke="#c2410c" strokeWidth="2.2" />
            <ellipse cx="117" cy="156" rx="14" ry="8" fill="#f97316" stroke="#c2410c" strokeWidth="2.2" />
            <ellipse cx="100" cy="102" rx="40" ry="52" fill="#1e293b" stroke="#0f172a" strokeWidth="3" />
            <path d="M72 90 C72 68 86 64 100 72 C114 64 128 68 128 90 C130 124 124 148 100 148 C76 148 70 124 72 90 Z" fill="#f8fafc" />
            <g className="mascot-scarf">
              <path d="M122 104 C144 102 158 112 162 126 C150 128 136 122 122 114 Z" fill="#ef4444" stroke="#b91c1c" strokeWidth="2.2" strokeLinejoin="round" />
              <path d="M148 112 L156 122" stroke="#fde047" strokeWidth="2.5" strokeLinecap="round" />
            </g>
            <rect x="64" y="98" width="72" height="12" rx="6" fill="#ef4444" stroke="#b91c1c" strokeWidth="2.2" />
            <rect x="64" y="50" width="72" height="8" rx="4" fill="#334155" />
            <circle cx="85" cy="54" r="10" fill="#38bdf8" stroke="#f97316" strokeWidth="3.2" />
            <circle cx="115" cy="54" r="10" fill="#38bdf8" stroke="#f97316" strokeWidth="3.2" />
            <path d="M81 50 L87 50 M111 50 L117 50" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" />
            <g className="mascot-eyes">
              <ellipse cx="86" cy="76" rx="5.5" ry="7" fill="#0f172a" />
              <circle cx="88" cy="73.5" r="2.2" fill="#ffffff" />
              <ellipse cx="114" cy="76" rx="5.5" ry="7" fill="#0f172a" />
              <circle cx="116" cy="73.5" r="2.2" fill="#ffffff" />
            </g>
            <ellipse cx="76" cy="86" rx="5" ry="3" fill="#fb7185" opacity="0.55" />
            <ellipse cx="124" cy="86" rx="5" ry="3" fill="#fb7185" opacity="0.55" />
            <path d="M90 83 Q100 96 110 83 Q100 79 90 83 Z" fill="#fb923c" stroke="#c2410c" strokeWidth="2" strokeLinejoin="round" />
          </g>
        </svg>
      );
  }
}
