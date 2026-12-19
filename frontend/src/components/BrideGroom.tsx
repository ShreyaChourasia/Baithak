// BrideGroom.tsx: animated bride & groom figurine for Baithak.
// Idle: breathing, blinking, swaying veil, jhumkas and turban plume.
// Hover/focus: they lean toward each other.
// Celebrate: change the `celebrate` prop (e.g. pass the plan version) or click it
//   -> little hop, a heart, and a shower of marigold petals.
// No dependencies. Respects prefers-reduced-motion (see BrideGroom.css).
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import './BrideGroom.css';

type Props = {
  /** Width in px. Height follows the 240:182 artwork ratio. */
  size?: number;
  /** Change this value to trigger the celebration (e.g. plan version, or Date.now()). */
  celebrate?: string | number;
  /** Accessible name. */
  label?: string;
  className?: string;
};

export function BrideGroom({ size = 120, celebrate, label = 'Priya and Arjun, the bride and groom', className = '' }: Props) {
  const titleId = useId();
  const [on, setOn] = useState(false);
  const timer = useRef<number>(0);
  const first = useRef(true);

  const play = () => {
    setOn(false);
    // restart the CSS animations on the next frame
    requestAnimationFrame(() => requestAnimationFrame(() => setOn(true)));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOn(false), 2800);
  };

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (celebrate !== undefined) play();
  }, [celebrate]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <span
      className={`bg-couple ${on ? 'is-celebrating' : ''} ${className}`}
      tabIndex={0}
      role="button"
      aria-label={`${label}. Press to celebrate.`}
      onClick={play}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(); } }}
    >
      <svg viewBox="0 0 240 182" width={size} height={Math.round(size * 182 / 240)} role="img" aria-labelledby={titleId}>
        <title id={titleId}>{label}</title>

        {/* ground shadows */}
        <ellipse cx="88" cy="172" rx="30" ry="4" fill="#5A3A1E" opacity=".14"/>
        <ellipse cx="153" cy="172" rx="36" ry="4.5" fill="#5A3A1E" opacity=".14"/>

        {/* ================= GROOM ================= */}
        <g className="bg-groom">
          <g className="bg-groom-body">
            {/* mojari shoes + churidar */}
            <ellipse cx="80" cy="168" rx="8" ry="3.6" fill="#9A6A33"/>
            <ellipse cx="97" cy="168" rx="8" ry="3.6" fill="#9A6A33"/>
            <rect x="76" y="140" width="9" height="28" rx="3.5" fill="#F4EAD8"/>
            <rect x="91" y="140" width="9" height="28" rx="3.5" fill="#F4EAD8"/>


            {/* sherwani */}
            <path d="M64 92 Q88 84 112 92 L118 151 Q88 158 58 151 Z" fill="#2F8475"/>
            <path d="M88 90 L88 154" stroke="#236457" strokeWidth="1.4"/>
            <path d="M58 148 Q88 155 118 148 L118 151 Q88 158 58 151 Z" fill="#E9B949"/>
            <g fill="#F2CF63">
              <circle cx="91.5" cy="100" r="1.6"/><circle cx="91.5" cy="109" r="1.6"/>
              <circle cx="91.5" cy="118" r="1.6"/><circle cx="91.5" cy="127" r="1.6"/>
            </g>
            {/* stole */}
            <path d="M67 92 Q91 103 113 134 L106 138 Q86 112 63 99 Z" fill="#7D1F3A"/>
            <path d="M67 92 Q91 103 113 134" stroke="#E9B949" strokeWidth="1.2" fill="none"/>

            {/* arms */}
            <path d="M67 96 Q55 114 57 134" stroke="#28705F" strokeWidth="11" strokeLinecap="round" fill="none"/>
            <path d="M109 96 Q121 114 119 134" stroke="#28705F" strokeWidth="11" strokeLinecap="round" fill="none"/>
            <path d="M53 131 L61 131" stroke="#E9B949" strokeWidth="2" strokeLinecap="round"/>
            <path d="M115 131 L123 131" stroke="#E9B949" strokeWidth="2" strokeLinecap="round"/>
            <circle cx="57" cy="137.5" r="5" fill="#E2AC84"/>
            <circle cx="119" cy="137.5" r="5" fill="#E2AC84"/>

            {/* neck */}
            <rect x="83" y="74" width="10" height="14" rx="3" fill="#D79C74"/>

            {/* garland */}
            <path className="bg-mala" d="M71 89 Q88 134 105 89" stroke="#EE9A2E" strokeWidth="6.2" strokeLinecap="round" strokeDasharray="0 6.5" fill="none"/>
            <path className="bg-mala" d="M71 89 Q88 134 105 89" stroke="#F7CB4D" strokeWidth="5" strokeLinecap="round" strokeDasharray="0 6.5" strokeDashoffset="3.25" fill="none"/>

            {/* head */}
            <circle cx="66.5" cy="61" r="4" fill="#D79C74"/>
            <circle cx="109.5" cy="61" r="4" fill="#D79C74"/>
            <circle cx="88" cy="58" r="22" fill="#E2AC84"/>

            {/* turban tail behind */}
            <path className="bg-turra bg-part" d="M108 46 Q122 60 116 88 Q112 80 110 66 Q107 56 104 50 Z" fill="#D98F2B"/>

            {/* safa */}
            <path d="M64 55 Q60 28 88 26 Q116 28 112 55 Q101 44 88 45 Q75 44 64 55 Z" fill="#E8A33D"/>
            <path d="M66 46 Q88 33 110 46" stroke="#C9842A" strokeWidth="1.6" fill="none"/>
            <path d="M68 39 Q88 28 108 39" stroke="#C9842A" strokeWidth="1.6" fill="none"/>
            <path d="M64 55 Q88 38 112 55" stroke="#C9842A" strokeWidth="1.2" fill="none" opacity=".6"/>

            {/* kalgi */}
            <g className="bg-kalgi bg-part">
              <path d="M88 36 Q81 20 92 9 Q90 21 92 34 Z" fill="#FFF6E6"/>
              <path d="M88 36 Q81 20 92 9" stroke="#E9B949" strokeWidth="1" fill="none"/>
              <circle cx="88.5" cy="37" r="3.6" fill="#E9B949"/>
              <circle cx="88.5" cy="37" r="1.9" fill="#C8366B"/>
            </g>

            {/* face */}
            <g className="bg-eyes bg-part">
              <ellipse cx="80" cy="60" rx="2.1" ry="2.7" fill="#2A1A14"/>
              <ellipse cx="96" cy="60" rx="2.1" ry="2.7" fill="#2A1A14"/>
            </g>
            <path d="M76.5 55 Q80 53.5 83 55" stroke="#3A2418" strokeWidth="1.3" fill="none" strokeLinecap="round"/>
            <path d="M93 55 Q96 53.5 99.5 55" stroke="#3A2418" strokeWidth="1.3" fill="none" strokeLinecap="round"/>
            <circle cx="74.5" cy="66" r="3.8" fill="#E77B7B" opacity=".32"/>
            <circle cx="101.5" cy="66" r="3.8" fill="#E77B7B" opacity=".32"/>
            <path d="M82 65.8 Q85.2 63.6 88 65 Q90.8 63.6 94 65.8" stroke="#2A1A14" strokeWidth="1.9" fill="none" strokeLinecap="round"/>
            <path d="M83.5 69.2 Q88 72.8 92.5 69.2" stroke="#8A3B2B" strokeWidth="1.5" fill="none" strokeLinecap="round"/>
          </g>
        </g>

        {/* ================= BRIDE ================= */}
        <g className="bg-bride">
          <g className="bg-bride-body">
            {/* veil, back part */}
            <path className="bg-veil bg-part" d="M131 50 Q129 28 153 27 Q177 28 175 50 L186 124 Q178 130 171 118 L169 74 Q153 64 137 74 L135 118 Q128 130 120 124 Z" fill="#D9446F" opacity=".9" stroke="#E9B949" strokeWidth="1.6"/>

            {/* lehenga */}
            <path d="M131 111 Q153 106 175 111 L190 163 Q153 172 116 163 Z" fill="#C8366B"/>
            <g stroke="#A82858" strokeWidth="1.1" opacity=".7" fill="none">
              <path d="M143 112 L133 164"/><path d="M153 110 L153 168"/><path d="M163 112 L173 164"/>
            </g>
            <g fill="#F2CF63" opacity=".9">
              <circle cx="138" cy="128" r="1.3"/><circle cx="148" cy="122" r="1.3"/><circle cx="158" cy="122" r="1.3"/>
              <circle cx="168" cy="128" r="1.3"/><circle cx="133" cy="145" r="1.3"/><circle cx="145" cy="139" r="1.3"/>
              <circle cx="161" cy="139" r="1.3"/><circle cx="173" cy="145" r="1.3"/><circle cx="153" cy="150" r="1.3"/>
            </g>
            <path d="M118 156 Q153 165 188 156 L190 163 Q153 172 116 163 Z" fill="#E9B949"/>
            <path d="M118.5 158.5 Q153 167.5 188 158.5" stroke="#C8366B" strokeWidth=".9" strokeDasharray="2 2.4" fill="none"/>

            {/* arms */}
            <path d="M140 96 Q131 112 133 127" stroke="#B52E60" strokeWidth="10" strokeLinecap="round" fill="none"/>
            <path d="M166 96 Q175 112 173 127" stroke="#B52E60" strokeWidth="10" strokeLinecap="round" fill="none"/>
            <g strokeWidth="2.2" strokeLinecap="round">
              <path d="M129.5 127.5 L136.5 127.5" stroke="#C0262D"/><path d="M129.8 130 L136.2 130" stroke="#F7EEDF"/>
              <path d="M169.5 127.5 L176.5 127.5" stroke="#C0262D"/><path d="M169.8 130 L176.2 130" stroke="#F7EEDF"/>
            </g>
            <circle cx="133" cy="134" r="4.6" fill="#E6B08A"/>
            <circle cx="173" cy="134" r="4.6" fill="#E6B08A"/>

            {/* choli */}
            <path d="M138 92 Q153 86 168 92 L170 114 Q153 118 136 114 Z" fill="#B52E60"/>
            <path d="M136 111 Q153 115 170 111 L170 114 Q153 118 136 114 Z" fill="#E9B949"/>

            {/* neck + necklace */}
            <rect x="148" y="74" width="10" height="14" rx="3" fill="#DCA27C"/>
            <path d="M145 86 Q153 95 161 86" stroke="#E9B949" strokeWidth="2.6" fill="none" strokeLinecap="round"/>
            <circle cx="153" cy="92.5" r="2.4" fill="#C0262D" stroke="#E9B949" strokeWidth="1.2"/>

            {/* garland */}
            <path className="bg-mala" d="M136 90 Q153 135 170 90" stroke="#EE9A2E" strokeWidth="6.2" strokeLinecap="round" strokeDasharray="0 6.5" fill="none"/>
            <path className="bg-mala" d="M136 90 Q153 135 170 90" stroke="#F7CB4D" strokeWidth="5" strokeLinecap="round" strokeDasharray="0 6.5" strokeDashoffset="3.25" fill="none"/>

            {/* head */}
            <circle cx="153" cy="58" r="21" fill="#E6B08A"/>
            {/* hair */}
            <path d="M132 59 Q130 33 153 33 Q176 33 174 59 Q167 44 153 44.5 Q139 44 132 59 Z" fill="#2B1B17"/>
            <circle cx="153" cy="31" r="8" fill="#2B1B17"/>
            {/* veil, front edge over hair */}
            <path className="bg-veil bg-part" d="M131 52 Q130 27 153 25 Q176 27 175 52 Q170 34 153 33 Q136 34 131 52 Z" fill="#D9446F" stroke="#E9B949" strokeWidth="1.6"/>
            {/* sindoor + maang tikka */}
            <path d="M153 34.5 L153 44" stroke="#C0262D" strokeWidth="1.8" strokeLinecap="round"/>
            <path d="M153 33 L153 44.5" stroke="#E9B949" strokeWidth=".9" strokeDasharray="1.4 1"/>
            <circle cx="153" cy="46.5" r="2.6" fill="#E9B949"/>
            <circle cx="153" cy="46.5" r="1.2" fill="#C0262D"/>
            <circle cx="153" cy="53" r="1.3" fill="#C0262D"/>

            {/* jhumkas */}
            <g className="bg-jhumka bg-part">
              <path d="M131.5 63 L131.5 66" stroke="#E9B949" strokeWidth="1"/>
              <path d="M127.5 70 Q131.5 63.5 135.5 70 Z" fill="#E9B949"/>
              <circle cx="129" cy="72" r="1" fill="#E9B949"/><circle cx="131.5" cy="72.6" r="1" fill="#C0262D"/><circle cx="134" cy="72" r="1" fill="#E9B949"/>
            </g>
            <g className="bg-jhumka bg-r bg-part">
              <path d="M174.5 63 L174.5 66" stroke="#E9B949" strokeWidth="1"/>
              <path d="M170.5 70 Q174.5 63.5 178.5 70 Z" fill="#E9B949"/>
              <circle cx="172" cy="72" r="1" fill="#E9B949"/><circle cx="174.5" cy="72.6" r="1" fill="#C0262D"/><circle cx="177" cy="72" r="1" fill="#E9B949"/>
            </g>

            {/* face */}
            <g className="bg-eyes bg-part">
              <ellipse cx="146" cy="60" rx="2" ry="2.6" fill="#2A1A14"/>
              <ellipse cx="160" cy="60" rx="2" ry="2.6" fill="#2A1A14"/>
            </g>
            <path d="M142.8 57.6 L144.2 58.6 M162.2 58.6 L163.6 57.6" stroke="#2A1A14" strokeWidth="1.1" strokeLinecap="round"/>
            <path d="M142.5 55 Q146 53.6 149 55" stroke="#3A2418" strokeWidth="1.1" fill="none" strokeLinecap="round"/>
            <path d="M157 55 Q160 53.6 163.5 55" stroke="#3A2418" strokeWidth="1.1" fill="none" strokeLinecap="round"/>
            <circle cx="140.5" cy="66" r="3.8" fill="#E77B7B" opacity=".38"/>
            <circle cx="165.5" cy="66" r="3.8" fill="#E77B7B" opacity=".38"/>
            <circle cx="156.4" cy="64.6" r="2.3" stroke="#E9B949" strokeWidth=".9" fill="none"/>
            <path d="M148.5 68.6 Q153 72.4 157.5 68.6" stroke="#B4344A" strokeWidth="1.6" fill="none" strokeLinecap="round"/>
          </g>
        </g>

        {/* ================= CELEBRATION ================= */}
        <path className="bg-heart bg-part" d="M120.5 30 C115.5 25.5 110 22.4 110 17.4 C110 14.2 112.7 12 115.4 12 C117.6 12 119.5 13.3 120.5 15.1 C121.5 13.3 123.4 12 125.6 12 C128.3 12 131 14.2 131 17.4 C131 22.4 125.5 25.5 120.5 30 Z" fill="#C8366B"/>
        <g>
          <ellipse className="bg-petal bg-part" cx="70"  cy="10" rx="3" ry="1.8" fill="#EE9A2E" style={{'--delay': '0s', '--drift': '8px', '--d': '2.1s'} as CSSProperties}/>
          <ellipse className="bg-petal bg-part" cx="86"  cy="4"  rx="3" ry="1.8" fill="#F7CB4D" style={{'--delay': '.15s', '--drift': '-6px', '--d': '2.4s'} as CSSProperties}/>
          <ellipse className="bg-petal bg-part" cx="102" cy="12" rx="3" ry="1.8" fill="#C8366B" style={{'--delay': '.3s', '--drift': '10px', '--d': '2.2s'} as CSSProperties}/>
          <ellipse className="bg-petal bg-part" cx="118" cy="2"  rx="3" ry="1.8" fill="#EE9A2E" style={{'--delay': '.05s', '--drift': '-9px', '--d': '2.5s'} as CSSProperties}/>
          <ellipse className="bg-petal bg-part" cx="134" cy="9"  rx="3" ry="1.8" fill="#F7CB4D" style={{'--delay': '.4s', '--drift': '7px', '--d': '2.0s'} as CSSProperties}/>
          <ellipse className="bg-petal bg-part" cx="150" cy="3"  rx="3" ry="1.8" fill="#C8366B" style={{'--delay': '.2s', '--drift': '-7px', '--d': '2.3s'} as CSSProperties}/>
          <ellipse className="bg-petal bg-part" cx="166" cy="11" rx="3" ry="1.8" fill="#EE9A2E" style={{'--delay': '.35s', '--drift': '9px', '--d': '2.2s'} as CSSProperties}/>
          <ellipse className="bg-petal bg-part" cx="182" cy="5"  rx="3" ry="1.8" fill="#F7CB4D" style={{'--delay': '.1s', '--drift': '-8px', '--d': '2.4s'} as CSSProperties}/>
          <ellipse className="bg-petal bg-part" cx="78"  cy="-6" rx="3" ry="1.8" fill="#C8366B" style={{'--delay': '.55s', '--drift': '6px', '--d': '2.3s'} as CSSProperties}/>
          <ellipse className="bg-petal bg-part" cx="126" cy="-8" rx="3" ry="1.8" fill="#F7CB4D" style={{'--delay': '.6s', '--drift': '-5px', '--d': '2.1s'} as CSSProperties}/>
          <ellipse className="bg-petal bg-part" cx="160" cy="-4" rx="3" ry="1.8" fill="#EE9A2E" style={{'--delay': '.5s', '--drift': '8px', '--d': '2.5s'} as CSSProperties}/>
        </g>
      </svg>
    </span>
  );
}

export default BrideGroom;
