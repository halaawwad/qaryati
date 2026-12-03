import { prisma } from '../../shared/db.js';
import { Prisma } from '@prisma/client';

export type CoverageSection = 'population' | 'historicalEvents' | 'landmarks' | 'heritage' | 'economy' | 'facilities';
export interface CoverageRow {
  section: CoverageSection;
  name_ar: string; name_en: string | null; latitude_present: boolean; longitude_present: boolean;
  location_description: string | null; historical_overview: string | null; elevation_present: boolean; area_present: boolean;
  total: bigint; pending: bigint; verified: bigint; rejected: bigint;
  active_source: bigint; no_source: bigint; unavailable_source: bigint;
  earliest_year: number | null; latest_year: number | null;
  preferred: bigint; alternatives: bigint; distinct_years: bigint; estimates: bigint; needs_review: bigint;
}
export interface VillageCoverageRepository { aggregate(id: string): Promise<CoverageRow[]> }

export function coverageQuery(id: string): Prisma.Sql {
    // Independent UNION branches prevent fan-out. The target CTE makes absence a 404
    // and the entire report is read from one PostgreSQL statement snapshot.
    return Prisma.sql`
      WITH target AS (SELECT * FROM villages WHERE id = ${id}::uuid AND deleted_at IS NULL),
      content AS (
        SELECT 'population'::text section, p.verification_status, p.source_id, p.reference_year AS observation_year,
          p.is_preferred, p.is_estimate, p.needs_review FROM population_records p JOIN target v ON v.id=p.village_id WHERE p.deleted_at IS NULL
        UNION ALL SELECT 'historicalEvents', e.verification_status, e.source_id, e.event_year, false, false, false FROM historical_events e JOIN target v ON v.id=e.village_id WHERE e.deleted_at IS NULL
        UNION ALL SELECT 'landmarks', l.verification_status, l.source_id, NULL::int, false, false, false FROM landmarks l JOIN target v ON v.id=l.village_id WHERE l.deleted_at IS NULL
        UNION ALL SELECT 'heritage', h.verification_status, h.source_id, NULL::int, false, false, false FROM heritage_items h JOIN target v ON v.id=h.village_id WHERE h.deleted_at IS NULL
        UNION ALL SELECT 'economy', e.verification_status, e.source_id, e.as_of_year, false, false, false FROM economic_activities e JOIN target v ON v.id=e.village_id WHERE e.deleted_at IS NULL
        UNION ALL SELECT 'facilities', f.verification_status, f.source_id, f.as_of_year, false, false, false FROM facilities f JOIN target v ON v.id=f.village_id WHERE f.deleted_at IS NULL
      ), aggregates AS (
        SELECT c.section, count(*) total,
          count(*) FILTER (WHERE c.verification_status='PENDING') pending,
          count(*) FILTER (WHERE c.verification_status='VERIFIED') verified,
          count(*) FILTER (WHERE c.verification_status='REJECTED') rejected,
          count(*) FILTER (WHERE s.id IS NOT NULL AND s.deleted_at IS NULL) active_source,
          count(*) FILTER (WHERE c.source_id IS NULL) no_source,
          count(*) FILTER (WHERE c.source_id IS NOT NULL AND (s.id IS NULL OR s.deleted_at IS NOT NULL)) unavailable_source,
          min(c.observation_year) earliest_year, max(c.observation_year) latest_year,
          count(*) FILTER (WHERE c.is_preferred) preferred,
          count(*) FILTER (WHERE NOT c.is_preferred) alternatives,
          count(DISTINCT c.observation_year) distinct_years,
          count(*) FILTER (WHERE c.is_estimate) estimates,
          count(*) FILTER (WHERE c.needs_review) needs_review
        FROM content c LEFT JOIN sources s ON s.id=c.source_id GROUP BY c.section
      )
      SELECT sections.section, v.name_ar, v.name_en, v.latitude IS NOT NULL latitude_present,
        v.longitude IS NOT NULL longitude_present, v.location_description, v.historical_overview,
        v.elevation_m IS NOT NULL elevation_present, v.area_dunums IS NOT NULL area_present,
        coalesce(a.total,0)::bigint total, coalesce(a.pending,0)::bigint pending,
        coalesce(a.verified,0)::bigint verified, coalesce(a.rejected,0)::bigint rejected,
        coalesce(a.active_source,0)::bigint active_source, coalesce(a.no_source,0)::bigint no_source,
        coalesce(a.unavailable_source,0)::bigint unavailable_source, a.earliest_year, a.latest_year,
        coalesce(a.preferred,0)::bigint preferred, coalesce(a.alternatives,0)::bigint alternatives,
        coalesce(a.distinct_years,0)::bigint distinct_years, coalesce(a.estimates,0)::bigint estimates,
        coalesce(a.needs_review,0)::bigint needs_review
      FROM target v CROSS JOIN (VALUES ('population'), ('historicalEvents'), ('landmarks'), ('heritage'), ('economy'), ('facilities')) sections(section)
      LEFT JOIN aggregates a ON a.section=sections.section
    `;
}
export const villageCoverageRepository: VillageCoverageRepository = {
  aggregate(id) { return prisma.$queryRaw<CoverageRow[]>(coverageQuery(id)); },
};
