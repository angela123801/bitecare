import { cn } from '@/lib/utils';

export interface ColumnDatum {
  label: string;
  value: number;
  /** Optional different fill (e.g. gray for the "no barangay set" bucket). */
  color?: string;
}

/**
 * Vertical column chart used by every analytics surface. Categories run along
 * the X axis, values up the Y axis. Label handling (the part that must never
 * clip or overlap):
 *  - Short series: labels sit horizontally under their column and wrap onto
 *    multiple lines, so nothing is truncated.
 *  - Long series or long names: labels slant diagonally from their column's
 *    center, spaced so consecutive labels never collide; the full name is
 *    always in the hover tooltip.
 * Both modes reserve enough height in the layout — labels are never cut off
 * by the card below them.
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
  const longest = data.reduce((m, d) => Math.max(m, d.label.length), 0);
  const rotate = data.length > 12 || longest > 12;
  // Long series: show every nth label so diagonal labels keep clear spacing.
  const stride = data.length <= 16 ? 1 : Math.ceil(data.length / 16);
  const labelSpace = rotate ? 78 : 44;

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

      {/* X axis labels — same slot layout as the columns above, so each label
          sits exactly under its own column. */}
      <div className="flex gap-2" style={{ marginTop: 6, height: labelSpace }}>
        <div className="w-8 flex-shrink-0" aria-hidden="true" />
        <div className="flex-1 flex justify-around gap-[2px]">
          {data.map((d, i) => {
            const visible = stride === 1 || i % stride === 0 || i === data.length - 1;
            return (
              <div key={d.label} className="relative flex-1 max-w-[42px]" title={d.label}>
                {rotate ? (
                  <span
                    className={cn(
                      'absolute top-0 left-1/2 origin-top-left whitespace-nowrap text-[10px] leading-tight text-gray-600 select-none',
                      !visible && 'invisible',
                    )}
                    style={{ transform: 'rotate(38deg) translate(2px, 2px)' }}
                  >
                    {d.label}
                  </span>
                ) : (
                  <span
                    className={cn(
                      'block w-full text-center whitespace-normal break-words text-[10px] leading-tight text-gray-600 select-none',
                      !visible && 'invisible',
                    )}
                  >
                    {d.label}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
