import { cn } from '@/lib/utils';

export interface ColumnDatum {
  label: string;
  value: number;
  /** Optional different fill (e.g. gray for zero rows or the "unspecified" bucket). */
  color?: string;
}

/**
 * Vertical column chart used by every analytics surface. Categories run along
 * the X axis, values up the Y axis. Long labels rotate diagonally so barangay
 * names stay readable without overlapping; on narrow screens only every nth
 * label is drawn. Columns animate to height and show their value above.
 */
export default function VerticalColumnChart({
  data,
  color = '#dc2626',
  height = 220,
}: {
  data: ColumnDatum[];
  /** Base column color (BiteCare primary red by default). */
  color?: string;
  height?: number;
}) {
  const max = Math.max(...data.map((d) => d.value), 1);
  const longest = Math.max(...data.map((d) => d.label.length), 0);
  const rotate = longest > 8;
  // Skip colliding labels on long series; always keep first and last.
  const stride = data.length <= 14 ? 1 : Math.ceil(data.length / 14);
  const labelSpace = rotate ? 56 : 24;

  return (
    <div>
      <div className="flex items-stretch gap-2" style={{ height }}>
        {/* Y axis: max / mid / zero labels */}
        <div className="flex flex-col justify-between text-[10px] text-gray-400 text-right w-8 flex-shrink-0 select-none" aria-hidden="true">
          <span>{max}</span>
          <span>{Math.round(max / 2)}</span>
          <span>0</span>
        </div>
        <div className="flex-1 relative">
          <div className="absolute inset-0 flex flex-col justify-between pointer-events-none" aria-hidden="true">
            <div className="border-t border-dashed border-gray-100" />
            <div className="border-t border-dashed border-gray-100" />
            <div className="border-t border-gray-200" />
          </div>
          <div className="absolute inset-0 flex items-end justify-around gap-[2px]">
            {data.map((d) => (
              <div
                key={d.label}
                className="relative flex-1 max-w-[42px] h-full flex items-end justify-center group cursor-default"
                title={`${d.label}: ${d.value}`}
              >
                <div
                  className="w-full rounded-t transition-all duration-500 ease-out group-hover:opacity-80 relative"
                  style={{
                    height: `${d.value > 0 ? Math.max((d.value / max) * 100, 2) : 0}%`,
                    background: d.color ?? color,
                  }}
                >
                  {d.value > 0 && (
                    <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[10px] font-semibold text-gray-700">
                      {d.value}
                    </span>
                  )}
                </div>
                <span className="sr-only">{`${d.label}: ${d.value}`}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      {/* X axis labels */}
      <div className="flex gap-2" style={{ marginTop: 4, height: labelSpace }}>
        <div className="w-8 flex-shrink-0" aria-hidden="true" />
        <div className="flex-1 flex justify-around gap-[2px]">
          {data.map((d, i) => (
            <div key={d.label} className="flex-1 max-w-[42px] flex justify-center">
              <span
                className={cn(
                  'text-[9px] leading-tight text-gray-500 select-none whitespace-nowrap',
                  rotate ? 'origin-top-left' : 'text-center truncate w-full',
                  !(stride === 1 || i % stride === 0 || i === data.length - 1) && 'invisible',
                )}
                style={rotate ? { transform: 'rotate(-40deg) translate(2px, 2px)' } : undefined}
                title={d.label}
              >
                {d.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
