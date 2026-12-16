import type { Severity } from '@/types';

/** Marker tint per severity for popup badges and the heatmap legend. */
export const SEVERITY_COLORS: Record<Severity, string> = {
  low: '#16a34a',
  moderate: '#f59e0b',
  high: '#f97316',
  critical: '#dc2626',
};

/** Marker tint per healthcare facility type. */
export const FACILITY_COLORS: Record<string, string> = {
  animal_bite_center: '#dc2626',
  health_center: '#2563eb',
  hospital: '#16a34a',
  vaccination_center: '#0d9488',
  veterinary_clinic: '#a16207',
};

/** Bite-incident markers are orange regardless of severity. */
export const INCIDENT_MARKER_COLOR = '#f97316';

/**
 * Facility pins use a classic round-headed map pin: a solid circular head
 * with a narrow, tapered, pointed stem — NOT the teardrop shape used for
 * incident markers. Drawn in a 26x38 viewBox; the tip sits at (13, 36).
 */
export const FACILITY_PIN_PATH = 'M13 36L10 21A9.5 9.5 0 1 1 16 21Z';
export const FACILITY_PIN_VIEWBOX = '0 0 26 38';

/** The user's current-location marker is purple. */
export const LOCATION_MARKER_COLOR = '#9333ea';

/**
 * White glyph drawn inside each facility marker, shared by the map markers
 * and the legend. All paths use fill (not stroke) so overlapping sub-shapes
 * render as one solid white icon.
 */
export const FACILITY_GLYPHS: Record<string, string> = {
  // Medical cross — Animal Bite Center
  animal_bite_center:
    '<path d="M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5z"/>',
  // Building with a cross — Health Center
  health_center:
    '<path d="M5 21V6h14v15h-4.5v-5h-5v5H5z"/><path d="M10.25 8h3.5v2.25H16v3.5h-2.25V16h-3.5v-2.25H8v-3.5h2.25z"/>',
  // Taller hospital building with a cross
  hospital:
    '<path d="M4 21V3h16v18h-5.5v-6h-5v6H4z"/><path d="M10.5 6h3v3h3v3h-3v3h-3v-3h-3V9h3z"/>',
};
