import { FACILITY_TYPE_LABELS, SEVERITY_LABELS } from '@/config/constants';
import {
  FACILITY_COLORS, FACILITY_GLYPHS, FACILITY_PIN_PATH, FACILITY_PIN_VIEWBOX,
  LOCATION_MARKER_COLOR, SEVERITY_COLORS,
} from '@/lib/mapColors';
import type { Severity } from '@/types';
import CollapsiblePanel from './CollapsiblePanel';
import { Info } from 'lucide-react';

interface MapLegendProps {
  collapsed: boolean;
  onToggle: () => void;
}

/** Only ABC Centers exist in the directory, so the legend lists that one category. */
const FACILITY_LEGEND_TYPES = ['animal_bite_center'];

/** A miniature copy of the actual map pin: same shape, color and glyph. */
function LegendPin({ color, glyph, shape = 'facility', selected = false }: { color: string; glyph?: string; shape?: 'facility' | 'incident'; selected?: boolean }) {
  const d = shape === 'facility' ? FACILITY_PIN_PATH : 'M13 0C5.8 0 0 5.8 0 13c0 9.7 13 21 13 21s13-11.3 13-21C26 5.8 20.2 0 13 0z';
  return (
    <svg
      width={18}
      height={26}
      viewBox={shape === 'facility' ? FACILITY_PIN_VIEWBOX : '0 0 26 38'}
      className="flex-shrink-0"
      aria-hidden="true"
      style={{ filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.3))' }}
    >
      <path
        d={d}
        fill={color}
        stroke="#ffffff"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      {glyph && (
        <g transform={shape === 'facility' ? 'translate(4.5,2.5) scale(0.72)' : 'translate(4.5,4.5) scale(0.72)'}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="#ffffff">{glyph}</svg>
        </g>
      )}
      {selected && <circle cx="13" cy="37" r="2.5" fill={color} stroke="#ffffff" strokeWidth="1.5" />}
    </svg>
  );
}

export default function MapLegend({ collapsed, onToggle }: MapLegendProps) {
  return (
    <CollapsiblePanel title="Legend" icon={Info} collapsed={collapsed} onToggle={onToggle}>
      <div className="space-y-1.5">
        <p className="text-[10px] font-semibold text-gray-400 uppercase">Healthcare facilities</p>
        {FACILITY_LEGEND_TYPES.map((type) => (
          <div key={type} className="flex items-center gap-2">
            <LegendPin color={FACILITY_COLORS[type]} glyph={FACILITY_GLYPHS[type]} shape="facility" />
            <span className="text-xs text-gray-700">
              {FACILITY_TYPE_LABELS[type] ?? type}s
            </span>
          </div>
        ))}

        <p className="text-[10px] font-semibold text-gray-400 uppercase pt-1.5">Bite reports</p>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            {(Object.keys(SEVERITY_COLORS) as Severity[]).map((s) => (
              <LegendPin key={s} color={SEVERITY_COLORS[s]} glyph='<path d="M13 7.5L18.75 17.5H7.25Z" fill="#ffffff" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"/>' shape="incident" />
            ))}
          </div>
          <span className="text-xs text-gray-700">Animal bite incident report (colored by severity)</span>
        </div>
        <div className="flex items-center gap-2">
          <span
            className="w-3 h-3 rounded flex-shrink-0"
            style={{
              background: 'linear-gradient(90deg,#16a34a,#f59e0b,#f97316,#dc2626)',
            }}
          />
          <span className="text-xs text-gray-700">Incident density / hotspots</span>
        </div>

        <p className="text-[10px] font-semibold text-gray-400 uppercase pt-1.5">Your location</p>
        <div className="flex items-center gap-2">
          <span
            className="flex-shrink-0 rounded-full flex items-center justify-center"
            style={{
              width: 16,
              height: 16,
              background: LOCATION_MARKER_COLOR,
              border: '2px solid #ffffff',
              boxShadow: '0 0 0 2px rgba(147,51,234,0.25)',
            }}
          >
            <svg width="8" height="8" viewBox="0 0 24 24" aria-hidden="true">
              <polygon points="3,11 22,2 13,21 11,13" fill="#ffffff" />
            </svg>
          </span>
          <span className="text-xs text-gray-700">Current location</span>
        </div>

        <p className="text-[10px] font-semibold text-gray-400 uppercase pt-1.5">Report severity</p>
        {(Object.keys(SEVERITY_LABELS) as Severity[]).map((s) => (
          <div key={s} className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: SEVERITY_COLORS[s] }} />
            <span className="text-xs text-gray-700">{SEVERITY_LABELS[s]}</span>
          </div>
        ))}
        <p className="text-[10px] text-gray-400 pt-1">Severity also shows as a colored tag on each report's popup.</p>
      </div>
    </CollapsiblePanel>
  );
}
