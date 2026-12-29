import { tr } from '../locale'
const seq = (n: number) => Array.from({ length: n }, (_, i) => i)
export default function Rack() {
  return (
    <svg
      className="rack"
      viewBox="0 0 640 465"
      aria-label={tr(
        'Техническая иллюстрация трёх серверов CommandX',
        'Technical drawing of three CommandX servers',
      )}
      role="img"
    >
      <defs>
        <pattern id="vents" width="5" height="5" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.3" fill="#060708" />
        </pattern>
        <pattern id="slots" width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M1 0v6" stroke="#0a0b0c" strokeWidth="3" />
        </pattern>
        <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse">
          <path d="M0 5L5 0" stroke="currentColor" opacity=".24" strokeWidth=".8" />
        </pattern>
      </defs>
      <g fill="none" stroke="currentColor" opacity=".32" strokeWidth=".8">
        <path
          d="M12 296L305 150L630 291M30 245L399 405L612 299M25 265L395 425L623 311M64 204L64 318M590 190V305M401 343v105M12 132L414 306M252 20l310 135"
          strokeDasharray="4 5"
        />
        {[
          [47, 101],
          [303, 16],
          [602, 244],
          [363, 421],
          [65, 313],
          [590, 140],
          [140, 352],
        ].map(([x, y]) => (
          <path key={x} d={'M' + x + ' ' + y + 'h12m-6 -6v12'} />
        ))}
      </g>
      <path d="M88 276L274 183L570 311L384 404Z" fill="url(#hatch)" />
      {[2, 1, 0].map((k) => (
        <g
          className={'unit unit-' + k}
          key={k}
          transform={'translate(91 ' + (117 + k * 79) + ')'}
          strokeLinejoin="round"
        >
          <g transform="matrix(1 .435 1 -.5 0 0)">
            <rect width="294" height="186" fill="#303337" stroke="#91959a" strokeWidth="1.1" />
            <path d="M4 10H289V176H4Z M18 14V172 M275 14V172" fill="none" stroke="#181a1d" />
            <path d="M6 12H287M20 14V172M277 14V172" stroke="#56595c" />
            <rect x="28" y="24" width="235" height="17" rx="1" fill="url(#vents)" />
            {seq(4).map((i) => (
              <rect key={i} x="28" y={130 + i * 9} width="186" height="6" fill="url(#slots)" />
            ))}
            {[9, 284].flatMap((x) =>
              [5, 43, 92, 139, 181].map((y) => (
                <circle key={x + '-' + y} cx={x} cy={y} r="2" fill="#101214" stroke="#696c70" />
              )),
            )}
            <g transform="translate(113 112) scale(1.7 -1.7)" fill="#fa904c">
              <path d="M0 1h8l10 13L8 27H0l10-13zM13 1h8l4 5L29 1h8L27 14l10 13h-8L13 6zM13 27l7-9 4 5-3 4z" />
            </g>
            <rect x="227" y="139" width="34" height="22" fill="#a3a5a4" />
            {seq(10).map((i) => (
              <path
                key={i}
                d={'M' + (230 + i * 3) + ' 143v15'}
                stroke="#27292b"
                strokeWidth={i % 3 === 0 ? 2 : 1}
              />
            ))}
          </g>
          <g transform="matrix(1 -.5 0 1 294 128)">
            <rect width="186" height="52" stroke="#64686c" fill="#16181a" />
            <path d="M2 5h182M2 47h182" stroke="#484b50" />
            {seq(4).map((i) => (
              <rect
                x={14 + 41 * i}
                key={i}
                y="10"
                width="33"
                height="31"
                fill="url(#slots)"
                stroke="#303235"
              />
            ))}
            <path d="M7 3v46m170 0V3" stroke="#676a6e" />
            <path d="M17 45h115" stroke="#888b8e" strokeWidth="1.5" />
          </g>
          <g transform="matrix(1 .435 0 1 0 0)">
            <rect width="294" height="52" fill="#222528" stroke="#83868a" />
            <path d="M1 2H293" stroke="#a2a4a7" />
            <path d="M1 50H293" stroke="#08090a" strokeWidth="3" />
            <rect x="9" y="7" width="276" height="38" fill="#131518" stroke="#51555a" />
            {seq(8).map((i) => (
              <g key={i} transform={'translate(' + (21 + i * 22) + ' 9)'}>
                <rect width="20" height="34" fill="#393c40" stroke="#090b0c" />
                <rect x="2" y="2" width="16" height="22" fill="url(#vents)" />
                <rect x="2" y="25" width="16" height="7" fill="#111316" />
                <path
                  className={i < k + 2 ? 'led led-' + i : undefined}
                  d="M4 28h6"
                  stroke={i < k + 2 ? '#ff9048' : '#737678'}
                  strokeWidth="2.4"
                />
              </g>
            ))}
            <rect x="205" y="11" width="35" height="30" fill="url(#vents)" />
            {[14, 27].map((y) => (
              <rect key={y} x="244" y={y} width="16" height="8" fill="#050607" stroke="#777b7f" />
            ))}
            <circle cx="271" cy="20" r="6" fill="#17191d" stroke="#fb944e" strokeWidth="2" />
            <path d="M266 35h10" stroke="#f08a4b" strokeWidth="3" />
            {[0, 281].map((x) => (
              <g key={x}>
                <rect x={x} y="5" width="13" height="42" stroke="#808589" fill="#373a3f" />
                <rect x={x + 3} y="10" width="7" height="32" fill="#101113" stroke="#909295" />
              </g>
            ))}
          </g>
        </g>
      ))}
      <g stroke="var(--accent)" fill="none" strokeWidth="1.2">
        <path d="M289 85L367 30h80M531 212l44-23h50M150 304l-64 44H20" />
        {[
          [289, 85],
          [531, 212],
          [150, 304],
        ].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="3" fill="var(--accent)" />
        ))}
      </g>
      <g fill="var(--sub)" fontFamily="var(--mono)" fontSize="12">
        <text x="390" y="23">
          CX–01
        </text>
        <text x="581" y="180">
          CX–02
        </text>
        <text x="21" y="340">
          CX–03
        </text>
      </g>
    </svg>
  )
}
